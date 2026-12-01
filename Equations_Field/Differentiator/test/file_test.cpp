// Tests for read_whole(): a missing file is reported with errno, an existing file is read completely.
// Run with `make test`.

#include <cerrno>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <unistd.h>

#include "lib/file_helper.h"
#include "check.h"

int main() {
    errno = 0;
    char* missing = read_whole("definitely_missing_differentiator_input.math");
    CHECK(missing == NULL && errno == ENOENT, "a missing file gives NULL and ENOENT (errno = %d)", errno);
    free(missing);

    char path[] = "/tmp/differentiator_file_test_XXXXXX";
    const int fd = mkstemp(path);
    CHECK(fd >= 0, "temporary file created");
    if (fd >= 0) {
        // Larger than any fixed buffer in the program, to exercise the read loop
        std::string content = "sin(x) + x^2\n";
        while (content.size() < 200000) content += "# padding line\n";
        const bool written = write(fd, content.data(), content.size()) == (ssize_t)content.size();
        close(fd);

        char* text = read_whole(path);
        CHECK(written && text != NULL && strlen(text) == content.size() && content == text,
              "a %zu byte file is read completely and null-terminated", content.size());
        free(text);

        FILE* empty = fopen(path, "w");
        if (empty) fclose(empty);
        text = read_whole(path);
        CHECK(text != NULL && text[0] == '\0', "an empty file gives an empty string");
        free(text);
        remove(path);
    }

    return TEST_RESULT();
}
