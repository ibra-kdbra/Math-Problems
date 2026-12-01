#include "file_helper.h"

#include <sys/stat.h>
#include <stdarg.h>
#include <stdlib.h>
#include <errno.h>

#include "util/dbg/debug.h"

int skip_to_char(FILE* file, const char target, char* const buffer, size_t limit) {
    if (file == NULL) return -1;

    int count = 0;

    while (true) {
        char in_c = (char)fgetc(file);

        if (in_c == target) return count;
        if (in_c == EOF) return -1;

        if (buffer && (count < (int)limit || limit == 0)) buffer[count] = in_c;
        count++;
    }
}

void fclose_void(FILE** ptr) {
    if (ptr == NULL) return;
    if (*ptr) fclose(*ptr);
}

size_t get_file_size(int fd) {
    struct stat buffer = {};
    if (fstat(fd, &buffer) != 0 || buffer.st_size < 0) return 0;
    return (size_t)buffer.st_size;
}

int caret_printf(caret_t* caret, const char* format, ...) {
    va_list args;
    va_start(args, format);

    int delta = vsprintf(*caret, format, args);
    *caret += delta;

    va_end(args);

    return delta;
}

char* read_whole(const char* fname) {
    int fd = open(fname, O_RDONLY);
    if (fd < 0) return NULL;  // errno is set by open()

    struct stat info = {};
    if (fstat(fd, &info) != 0 || info.st_size < 0) {
        const int saved_errno = errno;
        close(fd);
        errno = saved_errno;
        return NULL;
    }

    // The size is only a hint: read until end of file so that short reads are handled.
    size_t capacity = (size_t)info.st_size + 1;
    char* buffer = (char*) calloc(capacity, sizeof(*buffer));
    if (!buffer) {
        close(fd);
        errno = ENOMEM;
        return NULL;
    }

    size_t length = 0;
    while (true) {
        if (length + 1 >= capacity) {
            char* bigger = (char*) realloc(buffer, capacity * 2);
            if (!bigger) {
                free(buffer);
                close(fd);
                errno = ENOMEM;
                return NULL;
            }
            buffer = bigger;
            capacity *= 2;
        }
        const ssize_t count = read(fd, buffer + length, capacity - length - 1);
        if (count < 0) {
            if (errno == EINTR) continue;
            const int saved_errno = errno;
            free(buffer);
            close(fd);
            errno = saved_errno;
            return NULL;
        }
        if (count == 0) break;
        length += (size_t)count;
    }
    buffer[length] = '\0';

    close(fd);
    return buffer;
}

char* dynamic_sprintf(const char* format, ...) {
    va_list args;
    va_list args_copy;
    va_start(args, format);
    va_copy(args_copy, args);

    size_t length = (size_t)vsnprintf(NULL, 0, format, args_copy);

    va_end(args_copy);

    char* result = (char*) calloc(length + 1, sizeof(*result));
    _LOG_FAIL_CHECK_(result, "error", ERROR_REPORTS, { va_end(args); return NULL; }, &errno, ENOMEM);
    vsnprintf(result, length + 1, format, args);

    va_end(args);

    return result;
}