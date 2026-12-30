// The gallery, in the same text format that `--file` reads.
#pragma once

#include "grammar.hpp"

#include <array>

namespace lsys {

struct Entry {
    const char* id;
    const char* name;
    const char* note;
    const char* text;
};

inline constexpr std::array<Entry, 14> kGallery{{
    {"snowflake", "Koch snowflake", "every line grows a bump", R"(axiom = F--F--F
F = F+F--F+F
angle = 60
heading = 0
steps = 4
)"},
    {"arrowhead", "Sierpinski arrowhead", "one line that draws the Sierpinski triangle", R"(axiom = F
F = G-F-G
G = F+G+F
angle = 60
heading = 0
steps = 6
)"},
    {"dragon", "Dragon curve", "a strip of paper, folded in half again and again", R"(axiom = F
F = F+G
G = F-G
angle = 90
heading = 0
steps = 12
)"},
    {"c-curve", "Levy C curve", "every line becomes two sides of a right-angled triangle", R"(axiom = F
F = +F--F+
angle = 45
heading = 0
steps = 12
)"},
    {"gosper", "Gosper curve", "fills an island that seven smaller ones make up", R"(axiom = F
F = F-G--G+F++FF+G-
G = +F-GG--G-F++F+G
angle = 60
heading = 0
steps = 4
)"},
    {"hilbert", "Hilbert curve", "visits every small square of a large one", R"(axiom = A
A = +BF-AFA-FB+
B = -AF+BFB+FA-
angle = 90
heading = 0
steps = 5
)"},
    {"cube", "Hilbert curve in space", "visits every small cube of a large one", R"(axiom = X
X = ^\XF^\XFX-F^//XFX&F+//XFX-F/X-/
angle = 90
steps = 3
width = 1.4
)"},
    {"penrose", "Penrose tiling", "two kinds of tile that never repeat", R"(# R and B are triangles, sharp and blunt; r and b are their mirror images.
# L and M are ways that grow by the golden ratio.
axiom = [R]++[r][R]++[r][R]++[r][R]++[r][R]++[r]
R = [+LM----R][L++B]
r = [-LM++++r][L--b]
B = [M+++b][++L[++B]----r]
b = [M---B][--L[--b]++++R]
L = LM
M = L
end R = [F][+F]
end r = [F][-F]
end B = [F][+++F]
end b = [F][---F]
end L = f
end M = f(0.618034)
angle = 36
steps = 5
)"},
    {"weed", "Weed", "shoots branch while the stems below them stretch", R"(axiom = X
X = F[+X]F[-X]+X
F = FF
end X = @(4)
angle = 20
steps = 6
look = plant
)"},
    {"bush", "Bush", "one rule: every line becomes a small bush", R"(axiom = F
F = FF+[!+F-F-F]-[!-F+F+F]
angle = 22.5
steps = 4
look = plant
)"},
    {"wild", "Wild plant", "chance picks one of three rules for every shoot", R"(axiom = X
X:3 = F[!+X][!-X]FX
X:2 = F[!+X]FX
X:2 = F[!-X]FX
F = FF
end X = @(6)
angle = 28
steps = 6
look = plant
width = 1.6
)"},
    {"tree", "Tree", "every branch forks in two or three, as chance decides", R"(axiom = F(1.4)A
A:3 = *(0.86)F![&/(90)A]/(120)[&/(90)A]/(120)[&/(90)A]
A:2 = *(0.86)F![&/(90)A]/(180)[&/(90)A]
end A = [&(40)@(1.5)][^(40)@(1.5)][+(40)@(1.5)]
angle = 32
steps = 6
look = plant
width = 4.5
)"},
    {"spruce", "Spruce", "the oldest branches are the longest", R"(axiom = F(2)A
A = F[&B]/(72)[&B]/(72)[&B]/(72)[&B]/(72)[&B]/(36)A
B = !(0.93)F(0.45)[+(50)C][-(50)C]B
C = !(0.8)F(0.3)[+(35)@(0.7)][-(35)@(0.7)]C
end B = @
end C = @(0.8)
angle = 78
steps = 11
look = plant
width = 2.4
)"},
    {"lupin", "Lupin", "blossoms at the golden angle, so that none hides another", R"(axiom = F(5)L/(137.5)L/(137.5)L/(137.5)L/(137.5)LF(2)A
A = F(0.42)/(137.5)[&B]A
B = !(0.95)F(0.13)B
L = [&(70)!F(2.5)[+(60)@(3)][+(30)@(3.4)]@(3.6)[-(30)@(3.4)][-(60)@(3)]]
end A = %(0.7)
end B = %(1.6)
angle = 62
steps = 34
look = plant
width = 1.6
)"},
}};

}  // namespace lsys
