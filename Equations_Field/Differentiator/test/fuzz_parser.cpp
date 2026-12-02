// libFuzzer target (make fuzz): the parser and everything behind it on arbitrary bytes.

#include <cstddef>
#include <cstdint>
#include <string_view>

#include "expression.hpp"
#include "fuzz_common.hpp"

extern "C" int LLVMFuzzerTestOneInput(const std::uint8_t* data, std::size_t size) {
    if (size > 2000) return 0;                                   // long inputs only slow the search down
    fuzz::exercise(std::string_view(reinterpret_cast<const char*>(data), size));
    static unsigned runs = 0;
    if (++runs % 200 == 0) calc::release_all_nodes();           // nodes are never freed otherwise
    return 0;
}
