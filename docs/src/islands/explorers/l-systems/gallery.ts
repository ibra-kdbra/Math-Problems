/** The gallery of Math_Chaos/L_Systems (src/gallery.hpp), word for word. */
export interface Entry {
  id: string;
  label: string;
  name: string;
  hint: string;
  text: string;
}

const text = String.raw;
export const GALLERY = [
  {
    id: 'snowflake',
    label: 'Snowflake',
    name: 'Koch snowflake',
    hint: 'Every line grows a bump.',
    text: text`axiom = F--F--F
F = F+F--F+F
angle = 60
heading = 0
steps = 4`,
  },
  {
    id: 'arrowhead',
    label: 'Sierpinski',
    name: 'Sierpinski arrowhead',
    hint: 'One line that draws the Sierpinski triangle.',
    text: text`axiom = F
F = G-F-G
G = F+G+F
angle = 60
heading = 0
steps = 6`,
  },
  {
    id: 'dragon',
    label: 'Dragon',
    name: 'Dragon curve',
    hint: 'A strip of paper, folded in half again and again.',
    text: text`axiom = F
F = F+G
G = F-G
angle = 90
heading = 0
steps = 12`,
  },
  {
    id: 'c-curve',
    label: 'C curve',
    name: 'Levy C curve',
    hint: 'Every line becomes two sides of a right-angled triangle.',
    text: text`axiom = F
F = +F--F+
angle = 45
heading = 0
steps = 12`,
  },
  {
    id: 'gosper',
    label: 'Gosper',
    name: 'Gosper curve',
    hint: 'Fills an island that seven smaller ones make up.',
    text: text`axiom = F
F = F-G--G+F++FF+G-
G = +F-GG--G-F++F+G
angle = 60
heading = 0
steps = 4`,
  },
  {
    id: 'hilbert',
    label: 'Hilbert',
    name: 'Hilbert curve',
    hint: 'Visits every small square of a large one.',
    text: text`axiom = A
A = +BF-AFA-FB+
B = -AF+BFB+FA-
angle = 90
heading = 0
steps = 5`,
  },
  {
    id: 'cube',
    label: 'Cube',
    name: 'Hilbert curve in space',
    hint: 'Visits every small cube of a large one.',
    text: text`axiom = X
X = ^\XF^\XFX-F^//XFX&F+//XFX-F/X-/
angle = 90
steps = 3
width = 1.4`,
  },
  {
    id: 'penrose',
    label: 'Penrose',
    name: 'Penrose tiling',
    hint: 'Two kinds of tile that never repeat.',
    text: text`# R and B are triangles, sharp and blunt; r and b are their mirror images.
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
steps = 5`,
  },
  {
    id: 'weed',
    label: 'Weed',
    name: 'Weed',
    hint: 'Shoots branch while the stems below them stretch.',
    text: text`axiom = X
X = F[+X]F[-X]+X
F = FF
end X = @(4)
angle = 20
steps = 6
look = plant`,
  },
  {
    id: 'bush',
    label: 'Bush',
    name: 'Bush',
    hint: 'One rule: every line becomes a small bush.',
    text: text`axiom = F
F = FF+[!+F-F-F]-[!-F+F+F]
angle = 22.5
steps = 4
look = plant`,
  },
  {
    id: 'wild',
    label: 'Wild plant',
    name: 'Wild plant',
    hint: 'Chance picks one of three rules for every shoot.',
    text: text`axiom = X
X:3 = F[!+X][!-X]FX
X:2 = F[!+X]FX
X:2 = F[!-X]FX
F = FF
end X = @(6)
angle = 28
steps = 6
look = plant
width = 1.6`,
  },
  {
    id: 'tree',
    label: 'Tree',
    name: 'Tree',
    hint: 'Every branch forks in two or three, as chance decides.',
    text: text`axiom = F(1.4)A
A:3 = *(0.86)F![&/(90)A]/(120)[&/(90)A]/(120)[&/(90)A]
A:2 = *(0.86)F![&/(90)A]/(180)[&/(90)A]
end A = [&(40)@(1.5)][^(40)@(1.5)][+(40)@(1.5)]
angle = 32
steps = 6
look = plant
width = 4.5`,
  },
  {
    id: 'spruce',
    label: 'Spruce',
    name: 'Spruce',
    hint: 'The oldest branches are the longest.',
    text: text`axiom = F(2)A
A = F[&B]/(72)[&B]/(72)[&B]/(72)[&B]/(72)[&B]/(36)A
B = !(0.93)F(0.45)[+(50)C][-(50)C]B
C = !(0.8)F(0.3)[+(35)@(0.7)][-(35)@(0.7)]C
end B = @
end C = @(0.8)
angle = 78
steps = 11
look = plant
width = 2.4`,
  },
  {
    id: 'lupin',
    label: 'Lupin',
    name: 'Lupin',
    hint: 'Blossoms at the golden angle, so that none hides another.',
    text: text`axiom = F(5)L/(137.5)L/(137.5)L/(137.5)L/(137.5)LF(2)A
A = F(0.42)/(137.5)[&B]A
B = !(0.95)F(0.13)B
L = [&(70)!F(2.5)[+(60)@(3)][+(30)@(3.4)]@(3.6)[-(30)@(3.4)][-(60)@(3)]]
end A = %(0.7)
end B = %(1.6)
angle = 62
steps = 34
look = plant
width = 1.6`,
  },
] as const satisfies readonly Entry[];
export type SystemId = (typeof GALLERY)[number]['id'];
