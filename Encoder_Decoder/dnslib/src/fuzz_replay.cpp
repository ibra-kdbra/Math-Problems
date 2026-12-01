/**
 * Runs the fuzz target in fuzz_decode.cpp over saved inputs, without libFuzzer.
 *
 * Part of dnslib and distributed under the same University of Illinois/NCSA Open Source License
 * (see LICENSE).
 *
 * usage: fuzz_replay <file or directory>...
 * Every regular file is passed to LLVMFuzzerTestOneInput once; directories are read one level deep.
 * CTest runs it over ../fuzz/corpus, so every input kept there is a regression test.
 */

#include <cstdint>
#include <dirent.h>
#include <fstream>
#include <iostream>
#include <iterator>
#include <string>
#include <sys/stat.h>
#include <vector>

extern "C" int LLVMFuzzerTestOneInput(const uint8_t* data, size_t size);

static bool isDirectory(const std::string& path)
{
    struct stat st;
    return stat(path.c_str(), &st) == 0 && S_ISDIR(st.st_mode);
}

static void runFile(const std::string& path)
{
    std::ifstream in(path.c_str(), std::ios::binary);
    std::vector<char> data((std::istreambuf_iterator<char>(in)), std::istreambuf_iterator<char>());
    LLVMFuzzerTestOneInput(reinterpret_cast<const uint8_t*>(data.data()), data.size());
}

int main(int argc, char** argv)
{
    if (argc < 2)
    {
        std::cerr << "usage: fuzz_replay <file or directory>..." << std::endl;
        return 2;
    }

    size_t count = 0;
    for (int i = 1; i < argc; i++)
    {
        const std::string arg(argv[i]);
        if (!isDirectory(arg))
        {
            runFile(arg);
            count++;
            continue;
        }

        DIR* dir = opendir(arg.c_str());
        if (dir == NULL)
        {
            std::cerr << "cannot open " << arg << std::endl;
            return 2;
        }
        while (struct dirent* entry = readdir(dir))
        {
            const std::string path = arg + "/" + entry->d_name;
            if (entry->d_name[0] == '.' || isDirectory(path))
                continue;
            runFile(path);
            count++;
        }
        closedir(dir);
    }

    std::cout << "fuzz_replay: " << count << " inputs ran without a crash" << std::endl;
    return count > 0 ? 0 : 1;
}
