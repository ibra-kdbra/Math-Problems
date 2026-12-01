package sim

import (
	"fmt"
	"image"
	"image/png"
	"math"
	"math/rand/v2"
	"os"
	"slices"
)

// RGB is a colour with components in [0, 1].
type RGB struct{ R, G, B float64 }

// Palette gives each species a colour, blended over a background.
type Palette struct {
	Background RGB
	Colors     []RGB
}

// hsv converts hue (degrees), saturation and value to RGB.
func hsv(h, s, v float64) RGB {
	h = math.Mod(math.Mod(h, 360)+360, 360) / 60
	c := v * s
	x := c * (1 - math.Abs(math.Mod(h, 2)-1))
	var r, g, b float64
	switch int(h) {
	case 0:
		r, g, b = c, x, 0
	case 1:
		r, g, b = x, c, 0
	case 2:
		r, g, b = 0, c, x
	case 3:
		r, g, b = 0, x, c
	case 4:
		r, g, b = x, 0, c
	default:
		r, g, b = c, 0, x
	}
	m := v - c
	return RGB{r + m, g + m, b + m}
}

// RandomPalette picks k colours with hues spread around the colour wheel from a random starting
// hue: bright colours on a dark background, or (one time in five) dark, saturated colours on a
// light background.
func RandomPalette(rng *rand.Rand, k int) Palette {
	light := rng.IntN(5) == 0
	p := Palette{Background: RGB{0.02, 0.02, 0.03}}
	if light {
		p.Background = RGB{0.96, 0.95, 0.92}
	}
	start := 360 * rng.Float64()
	for i := range k {
		hue := start + 360*float64(i)/float64(k) + 20*(rng.Float64()-0.5)
		if light {
			p.Colors = append(p.Colors, hsv(hue, 0.75+0.25*rng.Float64(), 0.35+0.3*rng.Float64()))
		} else {
			p.Colors = append(p.Colors, hsv(hue, 0.55+0.4*rng.Float64(), 0.85+0.15*rng.Float64()))
		}
	}
	return p
}

// ShuffleColors permutes the colours between the species.
func (p *Palette) ShuffleColors(rng *rand.Rand) {
	rng.Shuffle(len(p.Colors), func(i, j int) { p.Colors[i], p.Colors[j] = p.Colors[j], p.Colors[i] })
}

// Levels maps trail values to brightness: value lo is dark, hi is full colour.
type Levels struct{ Lo, Hi float32 }

// AutoLevels returns, for each species, the 0.5th and 99.5th percentiles of its trail (from a
// regular sample of at most 65 536 cells), so that every species uses the full brightness range.
func (w *World) AutoLevels() []Levels {
	levels := make([]Levels, len(w.trails))
	for s, f := range w.trails {
		stride := max(1, len(f.V)/65536)
		sample := make([]float32, 0, len(f.V)/stride+1)
		for i := 0; i < len(f.V); i += stride {
			sample = append(sample, f.V[i])
		}
		slices.Sort(sample)
		at := func(q float64) float32 { return sample[int(q*float64(len(sample)-1))] }
		levels[s] = Levels{Lo: at(0.005), Hi: at(0.995)}
		if levels[s].Hi <= levels[s].Lo {
			levels[s].Hi = levels[s].Lo + 1
		}
	}
	return levels
}

// FixedLevels maps 0 to dark and four times the steady-state mean trail of each species to full
// colour, the same scale in every frame.
func (w *World) FixedLevels() []Levels {
	levels := make([]Levels, len(w.trails))
	for s := range levels {
		levels[s] = Levels{Lo: 0, Hi: 4 / w.scale[s]}
	}
	return levels
}

// Render draws the trails with the default tone curve (gamma 0.7) and no glow; see RenderStyle.
func (w *World) Render(p Palette, levels []Levels, img *image.NRGBA) *image.NRGBA {
	return w.RenderStyle(Style{Palette: p, Levels: levels}, img)
}

// RenderStyle draws the trails into an image of the grid's size. Each species contributes its
// colour with weight f(t), t being its trail value rescaled by its levels and clamped to [0, 1]
// and f the tone curve (t^0.7 by default):
//
//	pixel = background + sum_s f(t_s) (colour_s - background).
//
// With the filmic tone f is the identity and the sum is passed through an S-shaped curve instead.
// A glow, if requested, is added last. The image is reused when it has the right size.
func (w *World) RenderStyle(st Style, img *image.NRGBA) *image.NRGBA {
	if img == nil || img.Rect.Dx() != w.w || img.Rect.Dy() != w.h {
		img = image.NewNRGBA(image.Rect(0, 0, w.w, w.h))
	}
	k := len(w.trails)
	levels := st.Levels
	if levels == nil {
		levels = w.AutoLevels()
	}
	// The brightness curve as a lookup table over 1024 levels.
	const steps = 1024
	var curve [steps + 1]float32
	for i := range curve {
		curve[i] = float32(st.Tone.curve(float64(i) / steps))
	}
	bg := st.Palette.Background
	delta := make([]RGB, k)
	for s := range k {
		c := st.Palette.Colors[s%len(st.Palette.Colors)]
		delta[s] = RGB{c.R - bg.R, c.G - bg.G, c.B - bg.B}
	}
	film := st.Tone == ToneFilmic
	bands := w.rowBands()
	w.parallel(len(bands), func(b int) {
		for y := bands[b][0]; y < bands[b][1]; y++ {
			row := img.Pix[y*img.Stride : y*img.Stride+4*w.w]
			for x := 0; x < w.w; x++ {
				r, g, bl := bg.R, bg.G, bg.B
				for s := range k {
					t := (w.trails[s].V[y*w.w+x] - levels[s].Lo) / (levels[s].Hi - levels[s].Lo)
					if t <= 0 {
						continue
					}
					v := float64(curve[int(min(t, 1)*steps)])
					r += v * delta[s].R
					g += v * delta[s].G
					bl += v * delta[s].B
				}
				if film {
					r, g, bl = filmic(filmicExposure*r), filmic(filmicExposure*g), filmic(filmicExposure*bl)
				}
				row[4*x] = toByte(r)
				row[4*x+1] = toByte(g)
				row[4*x+2] = toByte(bl)
				row[4*x+3] = 255
			}
		}
	})
	ApplyGlow(img, st.Glow, GlowRadius(w.w, w.h))
	return img
}

func toByte(v float64) uint8 {
	switch {
	case v <= 0:
		return 0
	case v >= 1:
		return 255
	}
	return uint8(v*255 + 0.5)
}

// SavePNG writes an image as a PNG file, reporting failures of the write and of the close.
func SavePNG(path string, img image.Image) (err error) {
	f, err := os.Create(path)
	if err != nil {
		return err
	}
	defer func() {
		if cerr := f.Close(); err == nil && cerr != nil {
			err = cerr
		}
	}()
	if err := png.Encode(f, img); err != nil {
		return fmt.Errorf("encoding %s: %w", path, err)
	}
	return nil
}
