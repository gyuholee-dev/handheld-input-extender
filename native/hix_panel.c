// SPDX-License-Identifier: GPL-3.0-only
// hix-panel: turns on the built-in panel while gamescope shows the game on another output, and keeps it on.
//
//   hix-panel probe [card]                      lists connectors, crtcs and planes (read only)
//   hix-panel run <gamescope pid> <connector>   takes a copy of gamescope's DRM master, picks an idle crtc and primary plane for
//                                               the connector, writes their ids to the reserved file (libhix-drm-guard.so keeps
//                                               gamescope away from them) and commits a picture. Commands on stdin, one per line:
//                                                 fill RRGGBB     fill the screen with a colour
//                                                 raw <path>      show a file of XRGB8888 pixels, as large as the screen
//                                                 part X Y W H <path>   the same file, of which only this area has changed
//                                                                       since it was last shown: only that is copied
//                                                 bars            colour bars with a white stripe that keeps moving
//                                                 quit
//                                               It also stops, and gives everything back, when a monitor is plugged in or out.
//                                               It answers on stdout ("ready ..." / "ok" / "error ..."), and gives everything
//                                               back when it quits, when gamescope is gone, or on SIGTERM/SIGINT.
#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <poll.h>
#include <signal.h>
#include <time.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <sys/stat.h>
#include <sys/syscall.h>
#include <unistd.h>
#include <dirent.h>
#include <sys/socket.h>
#include <linux/netlink.h>
#include <xf86drm.h>
#include <xf86drmMode.h>
#include <drm_fourcc.h>

#define DEFAULT_RESERVED "/run/hix-drm-reserved"

static volatile sig_atomic_t stop;
static void on_signal(int sig) { (void)sig; stop = 1; }

static const char *reserved_path(void) {
    const char *path = getenv("HIX_DRM_RESERVED");
    return path && *path ? path : DEFAULT_RESERVED;
}

static const char *connector_name(drmModeConnector *c, char *buf, size_t size) {
    static const char *const kinds[] = {"Unknown", "VGA", "DVI-I", "DVI-D", "DVI-A", "Composite", "SVIDEO", "LVDS", "Component", "DIN", "DP", "HDMI-A", "HDMI-B", "TV", "eDP", "Virtual", "DSI"};
    const char *kind = c->connector_type < sizeof kinds / sizeof *kinds ? kinds[c->connector_type] : "Unknown";
    snprintf(buf, size, "%s-%u", kind, c->connector_type_id);
    return buf;
}

static uint64_t property_value(int fd, uint32_t object, uint32_t type, const char *name, uint32_t *id) {
    drmModeObjectProperties *props = drmModeObjectGetProperties(fd, object, type);
    uint64_t value = 0;
    if (id) *id = 0;
    if (!props) return 0;
    for (uint32_t i = 0; i < props->count_props; i++) {
        drmModePropertyRes *prop = drmModeGetProperty(fd, props->props[i]);
        if (prop && strcmp(prop->name, name) == 0) {
            if (id) *id = prop->prop_id;
            value = props->prop_values[i];
        }
        drmModeFreeProperty(prop);
    }
    drmModeFreeObjectProperties(props);
    return value;
}

static uint32_t property_id(int fd, uint32_t object, uint32_t type, const char *name) {
    uint32_t id;
    property_value(fd, object, type, name, &id);
    return id;
}

static int set_caps(int fd) {
    return drmSetClientCap(fd, DRM_CLIENT_CAP_UNIVERSAL_PLANES, 1) || drmSetClientCap(fd, DRM_CLIENT_CAP_ATOMIC, 1);
}

static int probe(const char *card) {
    int fd = open(card, O_RDWR | O_CLOEXEC);
    if (fd < 0) { fprintf(stderr, "error open %s: %s\n", card, strerror(errno)); return 1; }
    if (set_caps(fd)) { fprintf(stderr, "error client caps: %s\n", strerror(errno)); return 1; }
    drmModeRes *res = drmModeGetResources(fd);
    if (!res) { fprintf(stderr, "error resources\n"); return 1; }
    for (int i = 0; i < res->count_connectors; i++) {
        drmModeConnector *c = drmModeGetConnector(fd, res->connectors[i]);
        char name[32];
        printf("connector %u %s %s crtc=%u modes=%d\n", c->connector_id, connector_name(c, name, sizeof name),
               c->connection == DRM_MODE_CONNECTED ? "connected" : "disconnected",
               (uint32_t)property_value(fd, c->connector_id, DRM_MODE_OBJECT_CONNECTOR, "CRTC_ID", NULL), c->count_modes);
        drmModeFreeConnector(c);
    }
    for (int i = 0; i < res->count_crtcs; i++)
        printf("crtc %u index=%d active=%llu\n", res->crtcs[i], i, (unsigned long long)property_value(fd, res->crtcs[i], DRM_MODE_OBJECT_CRTC, "ACTIVE", NULL));
    drmModePlaneRes *planes = drmModeGetPlaneResources(fd);
    for (uint32_t i = 0; planes && i < planes->count_planes; i++) {
        drmModePlane *p = drmModeGetPlane(fd, planes->planes[i]);
        printf("plane %u type=%llu possible=0x%x crtc=%u fb=%u\n", p->plane_id,
               (unsigned long long)property_value(fd, p->plane_id, DRM_MODE_OBJECT_PLANE, "type", NULL), p->possible_crtcs, p->crtc_id, p->fb_id);
        drmModeFreePlane(p);
    }
    drmModeFreePlaneResources(planes);
    drmModeFreeResources(res);
    close(fd);
    return 0;
}

// gamescope's open DRM master: a copy of the file descriptor, which is the same open file, so the same master
static int take_master(pid_t pid) {
    int pidfd = syscall(SYS_pidfd_open, pid, 0);
    if (pidfd < 0) return -1;
    char dir[64];
    snprintf(dir, sizeof dir, "/proc/%d/fd", pid);
    DIR *fds = opendir(dir);
    int found = -1;
    for (struct dirent *entry; fds && (entry = readdir(fds)) && found < 0;) {
        int target = atoi(entry->d_name);
        if (target <= 2) continue;
        char link[512], path[128];
        snprintf(link, sizeof link, "%s/%s", dir, entry->d_name);
        ssize_t n = readlink(link, path, sizeof path - 1);
        if (n <= 0) continue;
        path[n] = 0;
        if (strncmp(path, "/dev/dri/card", 13) != 0) continue;
        int copy = syscall(SYS_pidfd_getfd, pidfd, target, 0);
        if (copy < 0) continue;
        if (drmIsMaster(copy)) found = copy;
        else close(copy);
    }
    if (fds) closedir(fds);
    close(pidfd);
    return found;
}

// two buffers: one is on the screen while the next picture is drawn into the other, then a page flip swaps them
struct area { int x0, y0, x1, y1; };      // empty when x1 <= x0

struct buffer {
    struct area due;      // what the picture file has and this buffer does not yet
    uint32_t handle, fb, pitch;
    uint64_t size;
    uint8_t *map;
    int stripe;   // where the white stripe was drawn into this buffer, -1 when there is none
    int stale;    // the buffer does not hold the colour bars yet
};

struct panel {
    int fd;
    uint32_t connector, crtc, crtc_index, plane, mode_blob, fb_prop;
    drmModeModeInfo mode;
    struct buffer buf[2];
    int front;
    int lit, animate;
    struct timespec started;
};

// an idle crtc that the connector can use, and a primary plane that nothing uses and that fits the crtc
static int choose(struct panel *p, const char *wanted) {
    drmModeRes *res = drmModeGetResources(p->fd);
    if (!res) return -1;
    drmModeConnector *conn = NULL;
    for (int i = 0; i < res->count_connectors && !conn; i++) {
        drmModeConnector *c = drmModeGetConnector(p->fd, res->connectors[i]);
        char name[32];
        if (strcmp(connector_name(c, name, sizeof name), wanted) == 0) conn = c; else drmModeFreeConnector(c);
    }
    if (!conn || conn->connection != DRM_MODE_CONNECTED || conn->count_modes < 1) { fprintf(stderr, "connector %s is not connected\n", wanted); return -1; }
    if (property_value(p->fd, conn->connector_id, DRM_MODE_OBJECT_CONNECTOR, "CRTC_ID", NULL)) { fprintf(stderr, "connector %s is already in use\n", wanted); return -1; }
    uint32_t possible = 0;
    for (int i = 0; i < conn->count_encoders; i++) {
        drmModeEncoder *e = drmModeGetEncoder(p->fd, conn->encoders[i]);
        if (e) { possible |= e->possible_crtcs; drmModeFreeEncoder(e); }
    }
    p->connector = conn->connector_id;
    p->mode = conn->modes[0];
    for (int i = 0; i < conn->count_modes; i++) if (conn->modes[i].type & DRM_MODE_TYPE_PREFERRED) { p->mode = conn->modes[i]; break; }
    drmModeFreeConnector(conn);
    int index = -1;
    for (int i = 0; i < res->count_crtcs && index < 0; i++)
        if ((possible & (1u << i)) && property_value(p->fd, res->crtcs[i], DRM_MODE_OBJECT_CRTC, "ACTIVE", NULL) == 0) index = i;
    if (index < 0) { fprintf(stderr, "no idle crtc\n"); drmModeFreeResources(res); return -1; }
    p->crtc = res->crtcs[index];
    p->crtc_index = index;
    drmModeFreeResources(res);
    drmModePlaneRes *planes = drmModeGetPlaneResources(p->fd);
    for (uint32_t i = 0; planes && i < planes->count_planes && !p->plane; i++) {
        drmModePlane *pl = drmModeGetPlane(p->fd, planes->planes[i]);
        if ((pl->possible_crtcs & (1u << index)) && pl->crtc_id == 0 && pl->fb_id == 0 &&
            property_value(p->fd, pl->plane_id, DRM_MODE_OBJECT_PLANE, "type", NULL) == 1 /* primary */)
            p->plane = pl->plane_id;
        drmModeFreePlane(pl);
    }
    drmModeFreePlaneResources(planes);
    if (!p->plane) { fprintf(stderr, "no free primary plane\n"); return -1; }
    return 0;
}

static int write_reserved(const struct panel *p) {
    char tmp[256];
    snprintf(tmp, sizeof tmp, "%s.tmp", reserved_path());
    FILE *file = fopen(tmp, "w");
    if (!file) return -1;
    fprintf(file, "%u,%u,%u\n", p->connector, p->crtc, p->plane);
    if (fclose(file) != 0) return -1;
    return rename(tmp, reserved_path());
}

static int make_buffer(struct panel *p, struct buffer *b) {
    struct drm_mode_create_dumb create = {.width = p->mode.hdisplay, .height = p->mode.vdisplay, .bpp = 32};
    if (drmIoctl(p->fd, DRM_IOCTL_MODE_CREATE_DUMB, &create)) return -1;
    b->handle = create.handle;
    b->pitch = create.pitch;
    b->size = create.size;
    uint32_t handles[4] = {create.handle}, pitches[4] = {create.pitch}, offsets[4] = {0};
    if (drmModeAddFB2(p->fd, p->mode.hdisplay, p->mode.vdisplay, DRM_FORMAT_XRGB8888, handles, pitches, offsets, &b->fb, 0)) return -1;
    struct drm_mode_map_dumb map = {.handle = create.handle};
    if (drmIoctl(p->fd, DRM_IOCTL_MODE_MAP_DUMB, &map)) return -1;
    b->map = mmap(NULL, create.size, PROT_READ | PROT_WRITE, MAP_SHARED, p->fd, map.offset);
    if (b->map == MAP_FAILED) { b->map = NULL; return -1; }
    b->stripe = -1;
    b->stale = 1;
    return 0;
}

static int commit(struct panel *p, int on) {
    drmModeAtomicReq *req = drmModeAtomicAlloc();
    int fd = p->fd;
    #define ADD(object, type, name, value) drmModeAtomicAddProperty(req, object, property_id(fd, object, type, name), value)
    if (on) {
        if (!p->mode_blob && drmModeCreatePropertyBlob(fd, &p->mode, sizeof p->mode, &p->mode_blob)) { drmModeAtomicFree(req); return -1; }
        ADD(p->connector, DRM_MODE_OBJECT_CONNECTOR, "CRTC_ID", p->crtc);
        ADD(p->crtc, DRM_MODE_OBJECT_CRTC, "MODE_ID", p->mode_blob);
        ADD(p->crtc, DRM_MODE_OBJECT_CRTC, "ACTIVE", 1);
        ADD(p->plane, DRM_MODE_OBJECT_PLANE, "FB_ID", p->buf[p->front].fb);
        ADD(p->plane, DRM_MODE_OBJECT_PLANE, "CRTC_ID", p->crtc);
        ADD(p->plane, DRM_MODE_OBJECT_PLANE, "SRC_X", 0);
        ADD(p->plane, DRM_MODE_OBJECT_PLANE, "SRC_Y", 0);
        ADD(p->plane, DRM_MODE_OBJECT_PLANE, "SRC_W", (uint64_t)p->mode.hdisplay << 16);
        ADD(p->plane, DRM_MODE_OBJECT_PLANE, "SRC_H", (uint64_t)p->mode.vdisplay << 16);
        ADD(p->plane, DRM_MODE_OBJECT_PLANE, "CRTC_X", 0);
        ADD(p->plane, DRM_MODE_OBJECT_PLANE, "CRTC_Y", 0);
        ADD(p->plane, DRM_MODE_OBJECT_PLANE, "CRTC_W", p->mode.hdisplay);
        ADD(p->plane, DRM_MODE_OBJECT_PLANE, "CRTC_H", p->mode.vdisplay);
    } else {
        ADD(p->plane, DRM_MODE_OBJECT_PLANE, "FB_ID", 0);
        ADD(p->plane, DRM_MODE_OBJECT_PLANE, "CRTC_ID", 0);
        ADD(p->crtc, DRM_MODE_OBJECT_CRTC, "ACTIVE", 0);
        ADD(p->crtc, DRM_MODE_OBJECT_CRTC, "MODE_ID", 0);
        ADD(p->connector, DRM_MODE_OBJECT_CONNECTOR, "CRTC_ID", 0);
    }
    #undef ADD
    int result = drmModeAtomicCommit(fd, req, DRM_MODE_ATOMIC_ALLOW_MODESET, NULL);
    drmModeAtomicFree(req);
    return result;
}

// shows the other buffer: no modeset, and no event is asked for (the event would land in gamescope's queue, the fd is shared).
// Without the non-block flag the commit returns when the flip is done, which is also what paces the animation.
static int flip(struct panel *p) {
    int back = 1 - p->front;
    if (!p->fb_prop) p->fb_prop = property_id(p->fd, p->plane, DRM_MODE_OBJECT_PLANE, "FB_ID");
    drmModeAtomicReq *req = drmModeAtomicAlloc();
    drmModeAtomicAddProperty(req, p->plane, p->fb_prop, p->buf[back].fb);
    int result = drmModeAtomicCommit(p->fd, req, 0, NULL);
    drmModeAtomicFree(req);
    if (result == 0) p->front = back;
    return result;
}

static uint32_t bar_colour(const struct panel *p, uint32_t x) {
    static const uint32_t colours[8] = {0xc0c0c0, 0xc0c000, 0x00c0c0, 0x00c000, 0xc000c0, 0xc00000, 0x0000c0, 0x101010};
    return colours[x * 8 / p->mode.hdisplay];
}

#define STRIPE_WIDTH 48
#define STRIPE_SPEED 600 /* pixels per second, whatever the refresh rate is */

// columns [from, to) of the colour bars, with the white stripe where it is (stripe < 0: none)
static void draw_cols(const struct panel *p, struct buffer *b, int from, int to, int stripe) {
    for (uint32_t y = 0; y < p->mode.vdisplay; y++) {
        uint32_t *row = (uint32_t *)(b->map + (uint64_t)y * b->pitch);
        for (int x = from; x < to; x++) row[x] = (stripe >= 0 && x >= stripe && x < stripe + STRIPE_WIDTH) ? 0xffffff : bar_colour(p, x);
    }
}

// the next frame of the animation goes into the back buffer, then it is shown
static int animate_frame(struct panel *p) {
    struct buffer *b = &p->buf[1 - p->front];
    struct timespec now;
    clock_gettime(CLOCK_MONOTONIC, &now);
    long ms = (now.tv_sec - p->started.tv_sec) * 1000 + (now.tv_nsec - p->started.tv_nsec) / 1000000;
    int stripe = (int)((ms * STRIPE_SPEED / 1000) % (p->mode.hdisplay - STRIPE_WIDTH));
    if (b->stale) { draw_cols(p, b, 0, p->mode.hdisplay, -1); b->stale = 0; }
    else if (b->stripe >= 0) draw_cols(p, b, b->stripe, b->stripe + STRIPE_WIDTH, -1);   // the old place goes back to the bars
    draw_cols(p, b, stripe, stripe + STRIPE_WIDTH, stripe);
    b->stripe = stripe;
    return flip(p);
}

static void start_bars(struct panel *p) {
    clock_gettime(CLOCK_MONOTONIC, &p->started);
    p->animate = 1;
}

static struct area joined(struct area a, struct area b) {
    if (a.x1 <= a.x0 || a.y1 <= a.y0) return b;
    if (b.x1 <= b.x0 || b.y1 <= b.y0) return a;
    return (struct area){a.x0 < b.x0 ? a.x0 : b.x0, a.y0 < b.y0 ? a.y0 : b.y0, a.x1 > b.x1 ? a.x1 : b.x1, a.y1 > b.y1 ? a.y1 : b.y1};
}

// neither buffer holds the picture file any more (something else was drawn into them)
static void forget_file(struct panel *p) {
    for (int i = 0; i < 2; i++) p->buf[i].due = (struct area){0, 0, p->mode.hdisplay, p->mode.vdisplay};
}

static void paint(const struct panel *p, struct buffer *b, uint32_t pixel) {
    for (uint32_t y = 0; y < p->mode.vdisplay; y++) {
        uint32_t *row = (uint32_t *)(b->map + (uint64_t)y * b->pitch);
        for (uint32_t x = 0; x < p->mode.hdisplay; x++) row[x] = pixel;
    }
    b->stale = 1;
}

static int fill(struct panel *p, uint32_t pixel) {
    p->animate = 0;
    paint(p, &p->buf[1 - p->front], pixel);
    p->buf[p->front].stale = 1;
    forget_file(p);
    return flip(p);
}

// the file is the whole picture; `changed` is what is new in it. The buffer that is drawn into also lacks what was new the
// time before, which only went into the other one.
static int show_file(struct panel *p, const char *path, struct area changed) {
    int width = p->mode.hdisplay, height = p->mode.vdisplay;
    if (changed.x0 < 0 || changed.y0 < 0 || changed.x1 > width || changed.y1 > height) return -1;
    // the file is in a folder of the desktop user and this is root: a plain file there and nothing a link leads to
    int file = open(path, O_RDONLY | O_CLOEXEC | O_NOFOLLOW | O_NONBLOCK);
    if (file < 0) return -1;
    struct stat found;
    if (fstat(file, &found) || !S_ISREG(found.st_mode)) { close(file); return -1; }
    struct buffer *b = &p->buf[1 - p->front];
    p->animate = 0;
    for (int i = 0; i < 2; i++) p->buf[i].due = joined(p->buf[i].due, changed);
    struct area a = b->due;
    for (int y = a.y0; y < a.y1; y++) {
        size_t bytes = (size_t)(a.x1 - a.x0) * 4;
        off_t at = ((off_t)y * width + a.x0) * 4;
        if (pread(file, b->map + (uint64_t)y * b->pitch + (size_t)a.x0 * 4, bytes, at) != (ssize_t)bytes) { close(file); return -1; }
    }
    close(file);
    b->due = (struct area){0, 0, 0, 0};
    b->stale = 1;
    p->buf[p->front].stale = 1;
    return flip(p);
}

// gives everything back: the panel off, the picture and the reserved file gone
static void release(struct panel *p) {
    if (p->lit) commit(p, 0);
    if (p->mode_blob) drmModeDestroyPropertyBlob(p->fd, p->mode_blob);
    for (int i = 0; i < 2; i++) {
        struct buffer *b = &p->buf[i];
        if (b->map) munmap(b->map, b->size);
        if (b->fb) drmModeRmFB(p->fd, b->fb);
        if (b->handle) {
            struct drm_mode_destroy_dumb destroy = {.handle = b->handle};
            drmIoctl(p->fd, DRM_IOCTL_MODE_DESTROY_DUMB, &destroy);
        }
    }
    unlink(reserved_path());
    close(p->fd);
}

// a monitor plugged in or out: the kernel says so with a hotplug event of the drm subsystem
static int open_hotplug(void) {
    int sock = socket(AF_NETLINK, SOCK_DGRAM | SOCK_CLOEXEC | SOCK_NONBLOCK, NETLINK_KOBJECT_UEVENT);
    struct sockaddr_nl address = {.nl_family = AF_NETLINK, .nl_groups = 1};
    if (sock >= 0 && bind(sock, (struct sockaddr *)&address, sizeof address)) { close(sock); return -1; }
    return sock;
}

static int hotplug_happened(int sock) {
    char text[2048];
    int seen = 0;
    ssize_t n;
    while (sock >= 0 && (n = recv(sock, text, sizeof text - 1, 0)) > 0) {
        text[n] = 0;
        int drm = 0, hotplug = 0;
        for (char *part = text; part < text + n; part += strlen(part) + 1) {
            if (strcmp(part, "SUBSYSTEM=drm") == 0) drm = 1;
            if (strcmp(part, "HOTPLUG=1") == 0) hotplug = 1;
        }
        if (drm && hotplug) seen = 1;
    }
    return seen;
}

static int run(pid_t pid, const char *connector) {
    // the signals are held back except while waiting, so that one cannot slip in between the check of `stop` and the wait
    sigset_t held, while_waiting;
    sigemptyset(&held);
    sigaddset(&held, SIGTERM);
    sigaddset(&held, SIGINT);
    sigprocmask(SIG_BLOCK, &held, &while_waiting);
    sigdelset(&while_waiting, SIGTERM);
    sigdelset(&while_waiting, SIGINT);
    struct sigaction action = {.sa_handler = on_signal};
    sigaction(SIGTERM, &action, NULL);
    sigaction(SIGINT, &action, NULL);
    signal(SIGPIPE, SIG_IGN);
    struct panel p = {0};
    p.fd = take_master(pid);
    if (p.fd < 0) { printf("error no DRM master in %d: %s\n", pid, strerror(errno)); return 1; }
    int pidfd = syscall(SYS_pidfd_open, pid, 0);
    if (choose(&p, connector) || write_reserved(&p)) { printf("error cannot choose the panel objects\n"); release(&p); return 1; }
    // gamescope has to see the file before this commit: the library reads it at its next write; one frame later is soon enough
    usleep(100 * 1000);
    if (make_buffer(&p, &p.buf[0]) || make_buffer(&p, &p.buf[1]) || (paint(&p, &p.buf[0], 0x00000000), 0) || commit(&p, 1)) {
        printf("error commit: %s\n", strerror(errno));
        release(&p);
        return 1;
    }
    p.lit = 1;
    forget_file(&p);
    int hotplug = open_hotplug();
    hotplug_happened(hotplug); // what came before is not news
    printf("ready %ux%u connector=%u crtc=%u plane=%u\n", p.mode.hdisplay, p.mode.vdisplay, p.connector, p.crtc, p.plane);
    fflush(stdout);
    char line[512];
    size_t used = 0;
    while (!stop) {
        struct pollfd fds[3] = {{.fd = 0, .events = POLLIN}, {.fd = pidfd, .events = POLLIN}, {.fd = hotplug, .events = POLLIN}};
        struct timespec no_wait = {0};
        if (ppoll(fds, 3, p.animate ? &no_wait : NULL, &while_waiting) < 0 && errno != EINTR) break;
        if (fds[1].revents) break; // gamescope is gone
        if (fds[2].revents && hotplug_happened(hotplug)) { puts("hotplug"); fflush(stdout); break; } // the panel is given back
        if (p.animate && animate_frame(&p)) { p.animate = 0; puts("error flip"); fflush(stdout); }
        if (!(fds[0].revents & (POLLIN | POLLHUP))) continue;
        ssize_t n = read(0, line + used, sizeof line - used - 1);
        if (n <= 0) break;
        used += n;
        char *end;
        while ((end = memchr(line, '\n', used))) {
            *end = 0;
            unsigned int colour;
            if (strcmp(line, "quit") == 0) { stop = 1; }
            else if (sscanf(line, "fill %x", &colour) == 1) puts(fill(&p, colour) ? "error fill" : "ok");
            else if (strcmp(line, "bars") == 0) { start_bars(&p); puts("ok"); }
            else if (strncmp(line, "raw ", 4) == 0) {
                forget_file(&p);
                puts(show_file(&p, line + 4, (struct area){0, 0, 0, 0}) ? "error raw" : "ok");
            } else if (strncmp(line, "part ", 5) == 0) {
                int x, y, w, h, path = 0;
                int read_all = sscanf(line, "part %d %d %d %d %n", &x, &y, &w, &h, &path) == 4 && path && w > 0 && h > 0;
                puts(!read_all || show_file(&p, line + path, (struct area){x, y, x + w, y + h}) ? "error part" : "ok");
            }
            else puts("error unknown command");
            fflush(stdout);
            used -= end + 1 - line;
            memmove(line, end + 1, used);
        }
    }
    release(&p);
    return 0;
}

int main(int argc, char **argv) {
    if (argc >= 2 && strcmp(argv[1], "probe") == 0) return probe(argc > 2 ? argv[2] : "/dev/dri/card1");
    if (argc == 4 && strcmp(argv[1], "run") == 0) return run((pid_t)atoi(argv[2]), argv[3]);
    fprintf(stderr, "usage: hix-panel probe [card] | run <gamescope pid> <connector>\n");
    return 2;
}
