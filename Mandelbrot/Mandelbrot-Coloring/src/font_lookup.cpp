#include "font_lookup.hpp"

#include <cstdlib>
#include <fstream>

#ifdef MANDELBROT_HAVE_FONTCONFIG
#include <fontconfig/fontconfig.h>
#endif

namespace mandel {

namespace {

bool readable(const std::string& path)
{
    return !path.empty() && std::ifstream(path, std::ios::binary).good();
}

#ifdef MANDELBROT_HAVE_FONTCONFIG
std::optional<std::string> fontconfig_match(const char* description)
{
    std::optional<std::string> found;
    FcConfig* config = FcInitLoadConfigAndFonts();
    if (config == nullptr)
        return found;
    FcPattern* pattern = FcNameParse(reinterpret_cast<const FcChar8*>(description));
    if (pattern != nullptr) {
        FcConfigSubstitute(config, pattern, FcMatchPattern);
        FcDefaultSubstitute(pattern);
        FcResult result = FcResultNoMatch;
        FcPattern* match = FcFontMatch(config, pattern, &result);
        if (match != nullptr) {
            FcChar8* file = nullptr;
            if (FcPatternGetString(match, FC_FILE, 0, &file) == FcResultMatch && file != nullptr)
                found = reinterpret_cast<const char*>(file);
            FcPatternDestroy(match);
        }
        FcPatternDestroy(pattern);
    }
    FcConfigDestroy(config);
    return found;
}
#endif

} // namespace

std::vector<std::string> monospace_font_paths()
{
    return {
        "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf",        // Debian, Ubuntu (fonts-dejavu-core)
        "/usr/share/fonts/dejavu-sans-mono-fonts/DejaVuSansMono.ttf", // Fedora
        "/usr/share/fonts/TTF/DejaVuSansMono.ttf",                    // Arch
        "/usr/share/fonts/truetype/liberation/LiberationMono-Regular.ttf",
        "/System/Library/Fonts/Menlo.ttc",  // macOS
        "/System/Library/Fonts/Monaco.ttf", // macOS
        "/Library/Fonts/Courier New.ttf",   // macOS
        "C:/Windows/Fonts/consola.ttf",     // Windows
        "C:/Windows/Fonts/cour.ttf",        // Windows
    };
}

std::optional<std::string> find_monospace_font(const bool use_environment)
{
    if (use_environment) {
        if (const char* chosen = std::getenv("MANDELBROT_FONT"); chosen != nullptr && readable(chosen))
            return std::string(chosen);
    }
#ifdef MANDELBROT_HAVE_FONTCONFIG
    for (const char* description : { "DejaVu Sans Mono:style=Book", "monospace:fontformat=TrueType" }) {
        const auto path = fontconfig_match(description);
        if (path && readable(*path))
            return path;
    }
#endif
    for (const auto& path : monospace_font_paths())
        if (readable(path))
            return path;
    return std::nullopt;
}

} // namespace mandel
