// SPDX-License-Identifier: GPL-3.0-only
// Loaded into gamescope with LD_PRELOAD. gamescope owns every output it knows of and turns off the ones it does not use; this
// library makes it leave the objects that the daemon has reserved for the built-in panel alone: a write to one of them in an
// atomic request is dropped. The reserved ids are in a file (see HIX_DRM_RESERVED), one line "id,id,id" (connector, crtc,
// plane). A missing or empty file reserves nothing.
//
// It also tells when gamescope has changed what the screens show (an atomic commit that sets a mode: at its start, and when a
// monitor comes or goes): a file in the user's runtime folder is replaced, which the daemon waits for with inotify.
#define _GNU_SOURCE
#include <dlfcn.h>
#include <stdint.h>
#include <stdlib.h>
#include <stdio.h>
#include <string.h>
#include <sys/stat.h>
#include <time.h>

#define MAX_RESERVED 32
#define NOTICE "hix-modeset"
#define ATOMIC_TEST_ONLY 0x0100          // DRM_MODE_ATOMIC_TEST_ONLY: nothing is changed
#define ATOMIC_ALLOW_MODESET 0x0400      // DRM_MODE_ATOMIC_ALLOW_MODESET: only commits that change the screens carry it
#define DEFAULT_FILE "/run/hix-drm-reserved"

typedef struct _drmModeAtomicReq *drmModeAtomicReqPtr;
typedef int (*add_property_fn)(drmModeAtomicReqPtr, uint32_t, uint32_t, uint64_t);
typedef int (*commit_fn)(int, drmModeAtomicReqPtr, uint32_t, void *);

static uint32_t reserved[MAX_RESERVED];
static int reserved_count;
static struct timespec reserved_stamp;
static int loaded;

static const char *reserved_file(void) {
    const char *path = getenv("HIX_DRM_RESERVED");
    return path && *path ? path : DEFAULT_FILE;
}

// Reads the file again when it has changed; the daemon rewrites it when the panel is taken or given back.
static void refresh(void) {
    struct stat st;
    if (stat(reserved_file(), &st) != 0) {
        reserved_count = 0;
        loaded = 0;
        return;
    }
    if (loaded && st.st_mtim.tv_sec == reserved_stamp.tv_sec && st.st_mtim.tv_nsec == reserved_stamp.tv_nsec) return;
    FILE *file = fopen(reserved_file(), "r");
    if (!file) return;
    int count = 0;
    char text[256] = "";
    if (fgets(text, sizeof text, file)) {
        for (char *part = strtok(text, ", \t\r\n"); part && count < MAX_RESERVED; part = strtok(NULL, ", \t\r\n")) {
            char *end;
            unsigned long id = strtoul(part, &end, 10);
            if (*end == '\0' && id > 0) reserved[count++] = (uint32_t)id;
        }
    }
    fclose(file);
    reserved_count = count;
    reserved_stamp = st.st_mtim;
    loaded = 1;
}

int drmModeAtomicAddProperty(drmModeAtomicReqPtr req, uint32_t object_id, uint32_t property_id, uint64_t value) {
    static add_property_fn real;
    if (!real) real = (add_property_fn)dlsym(RTLD_NEXT, "drmModeAtomicAddProperty");
    refresh();
    for (int i = 0; i < reserved_count; i++)
        if (reserved[i] == object_id) return 0; // libdrm returns the number of properties now in the request; a caller only checks for < 0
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
