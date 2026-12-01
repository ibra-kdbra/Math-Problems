// Writing files safely.

#pragma once

#include <filesystem>
#include <string>
#include <string_view>

namespace calc {

// Creates `folder` (and its parents) when it does not exist. False with `error` set on failure.
bool make_folder(const std::filesystem::path& folder, std::string& error);

// Writes `content` to `path` so that readers see either the old file or the complete new one: the
// text goes to a new file of the same folder that is then renamed over `path`. A symbolic link at
// `path` is replaced, never followed. False with `error` set on failure.
bool write_file(const std::filesystem::path& path, std::string_view content, std::string& error);

}  // namespace calc
