# SPDX-License-Identifier: GPL-3.0-only
# Needs a C compiler and libdrm (headers and library).
CC ?= cc
CFLAGS ?= -O2 -Wall -Wextra

all: libhix-drm-guard.so hix-panel

libhix-drm-guard.so: hix_drm_guard.c
	$(CC) $(CFLAGS) -pthread -shared -fPIC -o $@ $< -ldl

hix-panel: hix_panel.c
	$(CC) $(CFLAGS) -I/usr/include/libdrm -o $@ $< -ldrm

clean:
	rm -f libhix-drm-guard.so hix-panel
