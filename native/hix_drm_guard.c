// SPDX-License-Identifier: GPL-3.0-only
// Loaded into gamescope with LD_PRELOAD. gamescope owns every output it knows of and turns off the ones it does not use; this
// library makes it leave the objects that the daemon has reserved for the built-in panel alone: a write to one of them in an
// atomic request is dropped. The reserved ids are in a file (see HIX_DRM_RESERVED), one line "id,id,id" (connector, crtc,
// plane). A missing or empty file reserves nothing. The file is read when the first request is built and again whenever inotify
// says that it changed, on a thread of its own: gamescope's drawing only looks at the ids in memory.
//
// It also tells when gamescope has changed what the screens show (an atomic commit that sets a mode: at its start, and when a
// monitor comes or goes): a file in the user's runtime folder is replaced, which the daemon waits for with inotify.
#define _GNU_SOURCE
#include <dlfcn.h>
#include <errno.h>
#include <pthread.h>
#include <signal.h>
#include <stdatomic.h>
#include <stdint.h>
#include <stdlib.h>
#include <stdio.h>
#include <string.h>
#include <sys/inotify.h>
#include <unistd.h>

#define MAX_RESERVED 32
#define NOTICE "hix-modeset"
#define ATOMIC_TEST_ONLY 0x0100          // DRM_MODE_ATOMIC_TEST_ONLY: nothing is changed
#define ATOMIC_ALLOW_MODESET 0x0400      // DRM_MODE_ATOMIC_ALLOW_MODESET: only commits that change the screens carry it
#define DEFAULT_FILE "/run/hix-drm-reserved"

typedef struct _drmModeAtomicReq *drmModeAtomicReqPtr;
typedef int (*add_property_fn)(drmModeAtomicReqPtr, uint32_t, uint32_t, uint64_t);
typedef int (*commit_fn)(int, drmModeAtomicReqPtr, uint32_t, void *);

static _Atomic uint32_t reserved[MAX_RESERVED];      // 0 = unused: no object has that id
static char watched_name[512];                       // the file's name within its folder

static const char *reserved_file(void) {
    const char *path = getenv("HIX_DRM_RESERVED");
    return path && *path ? path : DEFAULT_FILE;
}

static void load(void) {
    uint32_t ids[MAX_RESERVED] = {0};
    int count = 0;
    char text[256] = "";
    FILE *file = fopen(reserved_file(), "r");
    if (file) {
        if (fgets(text, sizeof text, file)) {
            char *rest;
            for (char *part = strtok_r(text, ", \t\r\n", &rest); part && count < MAX_RESERVED; part = strtok_r(NULL, ", \t\r\n", &rest)) {
                char *end;
                unsigned long id = strtoul(part, &end, 10);
                if (*end == '\0' && id > 0) ids[count++] = (uint32_t)id;
            }
        }
        fclose(file);
    }
    for (int i = 0; i < MAX_RESERVED; i++) atomic_store(&reserved[i], ids[i]);
}

// Waits for the daemon to write or remove the file.
static void *follow(void *arg) {
    int watch = (int)(intptr_t)arg;
    _Alignas(struct inotify_event) char events[4096];
    for (;;) {
        ssize_t length = read(watch, events, sizeof events);
        if (length < 0 && errno == EINTR) continue;
        if (length <= 0) return NULL;
        int changed = 0;
        for (char *at = events; at < events + length;) {
            struct inotify_event *event = (struct inotify_event *)at;
            if ((event->mask & IN_Q_OVERFLOW) || (event->len && strcmp(event->name, watched_name) == 0)) changed = 1;
            at += sizeof *event + event->len;
        }
        if (changed) load();
    }
}

// Once, in the process that builds requests (gamescope); the library is also in its children, which never get here.
static void start(void) {
    char folder[512];
    snprintf(folder, sizeof folder, "%s", reserved_file());
    char *slash = strrchr(folder, '/');
    snprintf(watched_name, sizeof watched_name, "%s", slash ? slash + 1 : folder);
    if (!slash) strcpy(folder, ".");
    else if (slash == folder) folder[1] = '\0';
    else *slash = '\0';
    int watch = inotify_init1(IN_CLOEXEC);
    int watching = watch >= 0 && inotify_add_watch(watch, folder, IN_CLOSE_WRITE | IN_MOVED_TO | IN_MOVED_FROM | IN_DELETE) >= 0;
    load();      // after the watch is there, so that no change falls in between
    if (watching) {
        pthread_t thread;
        sigset_t all, before;      // the new thread takes none of gamescope's signals
        sigfillset(&all);
        pthread_sigmask(SIG_SETMASK, &all, &before);
        watching = pthread_create(&thread, NULL, follow, (void *)(intptr_t)watch) == 0;
        pthread_sigmask(SIG_SETMASK, &before, NULL);
        if (watching) pthread_detach(thread);
    }
    if (!watching) {
        fprintf(stderr, "hix-drm-guard: cannot watch %s; changes of the reserved ids will not be seen\n", reserved_file());
        if (watch >= 0) close(watch);
    }
}

int drmModeAtomicAddProperty(drmModeAtomicReqPtr req, uint32_t object_id, uint32_t property_id, uint64_t value) {
    static add_property_fn real;
    static pthread_once_t once = PTHREAD_ONCE_INIT;
    if (!real) real = (add_property_fn)dlsym(RTLD_NEXT, "drmModeAtomicAddProperty");
    pthread_once(&once, start);
    for (int i = 0; i < MAX_RESERVED; i++) {
        uint32_t id = atomic_load_explicit(&reserved[i], memory_order_relaxed);
        if (!id) break;
        if (id == object_id) return 0; // libdrm returns the number of properties now in the request; a caller only checks for < 0
    }
    return real(req, object_id, property_id, value);
}

// A new file moved over the old one, so that each time is one event.
static void tell(void) {
    const char *folder = getenv("XDG_RUNTIME_DIR");
    if (!folder || !*folder) return;
    char path[512], next[520];
    if ((size_t)snprintf(path, sizeof path, "%s/%s", folder, NOTICE) >= sizeof path) return;
    snprintf(next, sizeof next, "%s.new", path);
    FILE *file = fopen(next, "w");
    if (!file) return;
    fclose(file);
    rename(next, path);
}

int drmModeAtomicCommit(int fd, drmModeAtomicReqPtr req, uint32_t flags, void *user_data) {
    static commit_fn real;
    if (!real) real = (commit_fn)dlsym(RTLD_NEXT, "drmModeAtomicCommit");
    int result = real(fd, req, flags, user_data);
    if (result == 0 && (flags & ATOMIC_ALLOW_MODESET) && !(flags & ATOMIC_TEST_ONLY)) tell();
    return result;
}
