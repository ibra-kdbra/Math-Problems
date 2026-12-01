package main

import (
	"image"
	"image/color"
	"strings"
	"unicode"
)

const (
	glyphW   = 5
	glyphH   = 7
	advanceX = 6 // glyph width plus one column of space
	advanceY = 9 // glyph height plus two rows of space
)

// glyphFor returns the bitmap of r; lower case letters use the capitals and anything undefined
// is drawn as a hollow box.
func glyphFor(r rune) [glyphH]string {
	if g, ok := glyphs[unicode.ToUpper(r)]; ok {
		return g
	}
	return [glyphH]string{"#####", "#...#", "#...#", "#...#", "#...#", "#...#", "#####"}
}

// textSize returns the pixel size of text drawn at the given integer scale: the widest line and
// all lines (separated by "\n").
func textSize(text string, scale int) (w, h int) {
	lines := strings.Split(text, "\n")
	for _, l := range lines {
		w = max(w, (len([]rune(l))*advanceX-1)*scale)
	}
	return w, (len(lines)*advanceY - 2) * scale
}

// drawText draws text with its top-left corner at (x, y), each font pixel as a scale x scale
// square, clipped to the image. Newlines start a new line.
func drawText(img *image.NRGBA, x, y, scale int, text string, c color.NRGBA) {
	cx, cy := x, y
	for _, r := range text {
		if r == '\n' {
			cx, cy = x, cy+advanceY*scale
			continue
		}
		for row, bits := range glyphFor(r) {
			for col, ch := range bits {
				if ch == '#' {
					fillRect(img, cx+col*scale, cy+row*scale, scale, scale, c)
				}
			}
		}
		cx += advanceX * scale
	}
}

// fillRect paints a rectangle clipped to the image, blending the colour's alpha over the pixels.
func fillRect(img *image.NRGBA, x, y, w, h int, c color.NRGBA) {
	r := image.Rect(x, y, x+w, y+h).Intersect(img.Rect)
	for py := r.Min.Y; py < r.Max.Y; py++ {
		row := img.Pix[py*img.Stride : py*img.Stride+4*img.Rect.Dx()]
		for px := r.Min.X; px < r.Max.X; px++ {
			p := row[4*px : 4*px+4]
			a := int(c.A)
			p[0] = uint8((int(c.R)*a + int(p[0])*(255-a)) / 255)
			p[1] = uint8((int(c.G)*a + int(p[1])*(255-a)) / 255)
			p[2] = uint8((int(c.B)*a + int(p[2])*(255-a)) / 255)
			p[3] = 255
		}
	}
}

// drawPanel draws text on a translucent dark panel with a margin, its top-left corner at (x, y).
func drawPanel(img *image.NRGBA, x, y, scale int, text string, fg color.NRGBA) {
	w, h := textSize(text, scale)
	pad := 3 * scale
	fillRect(img, x, y, w+2*pad, h+2*pad, color.NRGBA{0, 0, 0, 190})
	drawText(img, x+pad, y+pad, scale, text, fg)
}

// fitScale returns the largest scale (at most limit) at which a panel with the text fits in a
// square picture of the given side, leaving a margin; at least 1.
func fitScale(text string, side, limit int) int {
	best := 1
	for s := 2; s <= limit; s++ {
		w, h := textSize(text, s)
		pad := 3 * s
		if w+2*pad+8*s <= side && h+2*pad+8*s <= side {
			best = s
		}
	}
	return best
}
