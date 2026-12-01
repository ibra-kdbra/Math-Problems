package sim

import (
	"fmt"
	"image"
	"math"
	"slices"
	"strings"
)

// Named palettes. A palette is a background and a ramp of anchor colours; species s of k takes
// the colour at position s/(k-1) along the ramp (a single species takes the last anchor, the
// brightest). The ramps are ordered so that neighbouring species get neighbouring colours.
type paletteDef struct {
	background RGB
	ramp       []RGB
}

var namedPalettes = map[string]paletteDef{
	// Slate blue haze under gold filaments.
	"black-gold": {RGB{0.01, 0.014, 0.03}, []RGB{{0.22, 0.42, 0.62}, {0.96, 0.78, 0.22}}},
	// Cyan to deep blue on near black.
	"cool": {RGB{0.01, 0.02, 0.04}, []RGB{{0.10, 0.35, 1.00}, {0.12, 0.85, 0.95}, {0.75, 0.95, 1.0}}},
	// Dark red through orange to pale yellow.
	"ember": {RGB{0.03, 0.01, 0.01}, []RGB{{0.80, 0.10, 0.05}, {1.0, 0.50, 0.08}, {1.0, 0.88, 0.45}}},
	// Green, teal and violet like polar light.
	"aurora": {RGB{0.01, 0.02, 0.03}, []RGB{{0.20, 1.00, 0.45}, {0.15, 0.75, 0.90}, {0.65, 0.35, 1.0}, {1.0, 0.45, 0.75}}},
	"ocean":  {RGB{0.0, 0.02, 0.06}, []RGB{{0.05, 0.30, 0.65}, {0.10, 0.65, 0.80}, {0.75, 0.95, 0.95}}},
	"sunset": {RGB{0.04, 0.02, 0.07}, []RGB{{0.55, 0.15, 0.65}, {0.95, 0.35, 0.35}, {1.0, 0.80, 0.40}}},
	"neon":   {RGB{0.02, 0.0, 0.04}, []RGB{{1.0, 0.1, 0.65}, {0.2, 0.9, 1.0}, {0.75, 1.0, 0.15}, {0.7, 0.3, 1.0}}},
	"mono":   {RGB{0.0, 0.0, 0.0}, []RGB{{0.55, 0.58, 0.62}, {1.0, 1.0, 1.0}}},
	// Dark ink on paper.
	"paper": {RGB{0.96, 0.95, 0.91}, []RGB{{0.10, 0.20, 0.45}, {0.55, 0.12, 0.15}, {0.12, 0.38, 0.25}}},
}

// PaletteNames lists the named palettes in alphabetical order (the random palette is not among
// them; see RandomPalette).
func PaletteNames() []string {
	names := make([]string, 0, len(namedPalettes))
	for n := range namedPalettes {
		names = append(names, n)
	}
	slices.Sort(names)
	return names
}

// NamedPalette returns the palette called name, with k colours taken along its ramp. The name is
// case-insensitive.
func NamedPalette(name string, k int) (Palette, error) {
	def, ok := namedPalettes[strings.ToLower(name)]
	if !ok {
		return Palette{}, fmt.Errorf("unknown palette %q (palettes: random, %s)", name, strings.Join(PaletteNames(), ", "))
	}
	p := Palette{Background: def.background}
	n := len(def.ramp)
	for s := range k {
		if k == 1 {
			p.Colors = append(p.Colors, def.ramp[n-1])
			continue
		}
		pos := float64(s) / float64(k-1) * float64(n-1)
		i := min(int(pos), n-2)
		f := pos - float64(i)
		a, b := def.ramp[i], def.ramp[i+1]
		p.Colors = append(p.Colors, RGB{a.R + f*(b.R-a.R), a.G + f*(b.G-a.G), a.B + f*(b.B-a.B)})
	}
	return p, nil
}

// Tone is the curve that maps a species' rescaled trail value t in [0, 1] to its brightness.
type Tone int

// Tone curves.
const (
	ToneGamma  Tone = iota // t^0.7: lifts the dim trails (the default)
	ToneLinear             // t
	ToneSoft               // smoothstep: deeper blacks and a gentle highlight roll-off
	ToneLog                // log(1 + 8t) / log 9: shows even the faintest trails
	ToneFilmic             // an S-shaped filmic curve applied to the summed colour, so overlapping species roll off to white
	numTones
)

var toneNames = [numTones]string{"gamma", "linear", "soft", "log", "filmic"}

// String returns the name of the curve.
func (t Tone) String() string {
	if t < 0 || t >= numTones {
		return "gamma"
	}
	return toneNames[t]
}

// ToneNames lists the tone curves.
func ToneNames() []string { return toneNames[:] }

// ParseTone finds a tone curve by name (case-insensitive).
func ParseTone(name string) (Tone, error) {
	for i, n := range toneNames {
		if strings.EqualFold(n, name) {
			return Tone(i), nil
		}
	}
	return ToneGamma, fmt.Errorf("unknown tone %q (tones: %s)", name, strings.Join(toneNames[:], ", "))
}

// Next returns the following tone curve, wrapping around.
func (t Tone) Next() Tone { return (t + 1) % numTones }

// curve returns the per-species brightness function of t in [0, 1].
func (t Tone) curve(x float64) float64 {
	switch t {
	case ToneLinear, ToneFilmic: // the filmic curve acts on the sum, see filmic
		return x
	case ToneSoft:
		return x * x * (3 - 2*x)
	case ToneLog:
		return math.Log1p(8*x) / math.Log(9)
	}
	return math.Pow(x, 0.7)
}

// filmic is an S-shaped tone curve for a linear colour component v >= 0 (the fit by K. Narkowicz
// of the ACES reference rendering transform), mapping 0 to 0 and large values towards 1.
func filmic(v float64) float64 {
	if v <= 0 {
		return 0
	}
	const a, b, c, d, e = 2.51, 0.03, 2.43, 0.59, 0.14
	r := (v * (a*v + b)) / (v*(c*v+d) + e)
	return math.Min(r, 1)
}

// filmicExposure scales the summed colour before the filmic curve, so that a fully lit species
// still reaches about 87 % of its colour.
const filmicExposure = 1.4

// Style is how a world is drawn.
type Style struct {
	Palette Palette
	Levels  []Levels // per species; nil: AutoLevels
	Tone    Tone
	Glow    float64 // strength of the glow added around bright areas, 0 for none
}

// ApplyGlow adds a soft halo to img in place: img += strength * blur(img), with a blur of the
// given radius in pixels (a box filter run twice, close to a Gaussian). Pixels saturate at 255.
func ApplyGlow(img *image.NRGBA, strength float64, radius int) {
	if strength <= 0 || radius < 1 {
		return
	}
	w, h := img.Rect.Dx(), img.Rect.Dy()
	if w < 2*radius+1 || h < 2*radius+1 {
		return
	}
	// Work on three float planes, one per channel.
	var plane [3][]float32
	tmp := make([]float32, w*h)
	for c := range plane {
		plane[c] = make([]float32, w*h)
		for i := range plane[c] {
			plane[c][i] = float32(img.Pix[img.Stride*(i/w)+4*(i%w)+c])
		}
	}
	for c := range plane {
		for range 2 {
			for y := range h {
				boxRows(plane[c], tmp, w, y, y+1, radius, 1)
			}
			boxColumns(tmp, plane[c], w, h, 0, h, radius, 1, make([]float64, w))
		}
	}
	for y := range h {
		row := img.Pix[y*img.Stride : y*img.Stride+4*w]
		for x := range w {
			for c := range 3 {
				v := float64(row[4*x+c]) + strength*float64(plane[c][y*w+x])
				row[4*x+c] = toByte(v / 255)
			}
		}
	}
}

// GlowRadius is the blur radius used for the glow on an image of the given size.
func GlowRadius(w, h int) int { return max(2, min(w, h)/64) }
