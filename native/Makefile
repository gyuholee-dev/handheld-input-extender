# SPDX-License-Identifier: GPL-3.0-only
# libhix-drm-guard.so: needs a C compiler and libdrm's headers (xf86drm.h is not used; only the symbol is wrapped).
CC ?= cc
CFLAGS ?= -O2 -Wall -Wextra

libhix-drm-guard.so: hix_drm_guard.c
	$(CC) $(CFLAGS) -shared -fPIC -o $@ $< -ldl

clean:
	rm -f libhix-drm-guard.so
