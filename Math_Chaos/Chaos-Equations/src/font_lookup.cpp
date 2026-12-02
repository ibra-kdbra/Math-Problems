#include "font_lookup.hpp"

#include <cstdlib>
#include <fstream>

#ifdef CHAOS_HAVE_FONTCONFIG
#include <fontconfig/fontconfig.h>
#endif

namespace chaos {

namespace {

bool readable(const std::string& path)
{
    return !path.empty() && std::ifstream(path, std::ios::binary).good();
}

#ifdef CHAOS_HAVE_FONTCONFIG
std::optional<std::string> fontconfigMatch(const char* description)
{
    std::optional<std::string> found;
    FcConfig* config = FcInitLoadConfigAndFonts();
    if (!config)
        return found;
    FcPattern* pattern = FcNameParse(reinterpret_cast<const FcChar8*>(description));
    if (pattern) {
        FcConfigSubstitute(config, pattern, FcMatchPattern);
        FcDefaultSubstitute(pattern);
        FcResult result = FcResultNoMatch;
        FcPattern* match = FcFontMatch(config, pattern, &result);
        if (match) {
            FcChar8* file = nullptr;
            if (FcPatternGetString(match, FC_FILE, 0, &file) == FcResultMatch && file)
                found = reinterpret_cast<const char*>(file);
            FcPatternDestroy(match);
        }
        FcPatternDestroy(pattern);
    }
    FcConfigDestroy(config);
    return found;
}
#endif

}  // namespace

std::optional<std::string> findSystemFont()
{
    if (const char* chosen = std::getenv("CHAOS_FONT"); chosen && readable(chosen))
        return std::string(chosen);
#ifdef CHAOS_HAVE_FONTCONFIG
    for (const char* description : {"DejaVu Sans:style=Book", "sans-serif:fontformat=TrueType"}) {
        const auto path = fontconfigMatch(description);
        if (path && readable(*path))
            return path;
    }
#endif
    for (const char* path : {
             "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",    // Debian, Ubuntu
             "/usr/share/fonts/dejavu-sans-fonts/DejaVuSans.ttf",  // Fedora
             "/usr/share/fonts/TTF/DejaVuSans.ttf",                // Arch
             "/Library/Fonts/Arial Unicode.ttf",                   // macOS
             "/System/Library/Fonts/Supplemental/Arial.ttf",       // macOS
             "C:/Windows/Fonts/arial.ttf",                         // Windows
         }) {
        if (readable(path))
            return std::string(path);
    }
    return std::nullopt;
}

}  // namespace chaos
