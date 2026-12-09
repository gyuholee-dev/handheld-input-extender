// SPDX-License-Identifier: GPL-3.0-only
// hix-panel: turns on the built-in panel while gamescope shows the game on another output, and keeps it on.
//
//   hix-panel probe [card]                      lists connectors, crtcs and planes (read only)
//   hix-panel run <gamescope pid> <connector>   takes a copy of gamescope's DRM master, picks an idle crtc and primary plane for
//                                               the connector, writes their ids to the reserved file (libhix-drm-guard.so keeps
//                                               gamescope away from them) and commits a picture. Commands on stdin, one per line:
//                                                 fill RRGGBB     fill the screen with a colour
//                                                 raw <path>      show a file of XRGB8888 pixels, as large as the screen
//                                                 quit
//                                               It answers on stdout ("ready ..." / "ok" / "error ..."), and gives everything
//                                               back when it quits, when gamescope is gone, or on SIGTERM/SIGINT.
#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <poll.h>
#include <signal.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <sys/stat.h>
#include <sys/syscall.h>
#include <unistd.h>
#include <dirent.h>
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

struct panel {
    int fd;
    uint32_t connector, crtc, crtc_index, plane, fb, handle, mode_blob;
    drmModeModeInfo mode;
    uint32_t pitch;
    uint64_t size;
    uint8_t *map;
    int lit;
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

static int make_buffer(struct panel *p) {
    struct drm_mode_create_dumb create = {.width = p->mode.hdisplay, .height = p->mode.vdisplay, .bpp = 32};
    if (drmIoctl(p->fd, DRM_IOCTL_MODE_CREATE_DUMB, &create)) return -1;
    p->handle = create.handle;
    p->pitch = create.pitch;
    p->size = create.size;
    uint32_t handles[4] = {create.handle}, pitches[4] = {create.pitch}, offsets[4] = {0};
    if (drmModeAddFB2(p->fd, p->mode.hdisplay, p->mode.vdisplay, DRM_FORMAT_XRGB8888, handles, pitches, offsets, &p->fb, 0)) return -1;
    struct drm_mode_map_dumb map = {.handle = create.handle};
    if (drmIoctl(p->fd, DRM_IOCTL_MODE_MAP_DUMB, &map)) return -1;
    p->map = mmap(NULL, create.size, PROT_READ | PROT_WRITE, MAP_SHARED, p->fd, map.offset);
    return p->map == MAP_FAILED ? -1 : 0;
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
        ADD(p->plane, DRM_MODE_OBJECT_PLANE, "FB_ID", p->fb);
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

static void fill(struct panel *p, uint32_t pixel) {
    for (uint32_t y = 0; y < p->mode.vdisplay; y++) {
        uint32_t *row = (uint32_t *)(p->map + (uint64_t)y * p->pitch);
        for (uint32_t x = 0; x < p->mode.hdisplay; x++) row[x] = pixel;
    }
}

static int show_raw(struct panel *p, const char *path) {
    FILE *file = fopen(path, "rb");
    if (!file) return -1;
    size_t row = (size_t)p->mode.hdisplay * 4;
    for (uint32_t y = 0; y < p->mode.vdisplay; y++)
        if (fread(p->map + (uint64_t)y * p->pitch, 1, row, file) != row) { fclose(file); return -1; }
    fclose(file);
    return 0;
}

// gives everything back: the panel off, the picture and the reserved file gone
static void release(struct panel *p) {
    if (p->lit) commit(p, 0);
    if (p->mode_blob) drmModeDestroyPropertyBlob(p->fd, p->mode_blob);
    if (p->map && p->map != MAP_FAILED) munmap(p->map, p->size);
    if (p->fb) drmModeRmFB(p->fd, p->fb);
    if (p->handle) {
        struct drm_mode_destroy_dumb destroy = {.handle = p->handle};
        drmIoctl(p->fd, DRM_IOCTL_MODE_DESTROY_DUMB, &destroy);
    }
    unlink(reserved_path());
    close(p->fd);
}

static int run(pid_t pid, const char *connector) {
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
    if (make_buffer(&p) || (fill(&p, 0x00202020), commit(&p, 1))) {
        printf("error commit: %s\n", strerror(errno));
        release(&p);
        return 1;
    }
    p.lit = 1;
    printf("ready %ux%u connector=%u crtc=%u plane=%u\n", p.mode.hdisplay, p.mode.vdisplay, p.connector, p.crtc, p.plane);
    fflush(stdout);
    char line[512];
    size_t used = 0;
    while (!stop) {
        struct pollfd fds[2] = {{.fd = 0, .events = POLLIN}, {.fd = pidfd, .events = POLLIN}};
        if (poll(fds, 2, 1000) < 0 && errno != EINTR) break;
        if (fds[1].revents) break; // gamescope is gone
        if (!(fds[0].revents & (POLLIN | POLLHUP))) continue;
        ssize_t n = read(0, line + used, sizeof line - used - 1);
        if (n <= 0) break;
        used += n;
        char *end;
        while ((end = memchr(line, '\n', used))) {
            *end = 0;
            unsigned int colour;
            if (strcmp(line, "quit") == 0) { stop = 1; }
            else if (sscanf(line, "fill %x", &colour) == 1) { fill(&p, colour); puts("ok"); }
            else if (strncmp(line, "raw ", 4) == 0) puts(show_raw(&p, line + 4) ? "error raw" : "ok");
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
