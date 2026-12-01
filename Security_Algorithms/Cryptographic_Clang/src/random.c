/* SPDX-License-Identifier: MIT */
#define _POSIX_C_SOURCE 200809L
#include "random.h"

#include <errno.h>
#include <fcntl.h>
#include <unistd.h>

int random_bytes(void *buf, size_t n)
{
    unsigned char *out = buf;
    int fd = open("/dev/urandom", O_RDONLY | O_CLOEXEC);
    if (fd < 0)
        return -1;
    while (n > 0) {
        ssize_t got = read(fd, out, n);
        if (got < 0 && errno == EINTR)
            continue;
        if (got <= 0) {
            close(fd);
            return -1;
        }
        out += got;
        n -= (size_t)got;
    }
    close(fd);
    return 0;
}
