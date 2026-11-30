package physarum

import (
	"image"
	"image/color"
	"image/png"
	"math"
	"os"
)

func Radians(degrees float32) float32 {
	return degrees * math.Pi / 180
}

func Degrees(radians float32) float32 {
	return radians * 180 / math.Pi
}

func SavePNG(path string, im image.Image, level png.CompressionLevel) error {
	file, err := os.Create(path)
	if err != nil {
		return err
	}
	encoder := png.Encoder{CompressionLevel: level}
	if err := encoder.Encode(file, im); err != nil {
		file.Close()
		return err
	}
	return file.Close()
}

func HexColor(x int) color.RGBA {
	r := uint8((x >> 16) & 0xff)
	g := uint8((x >> 8) & 0xff)
	b := uint8((x >> 0) & 0xff)
	return color.RGBA{r, g, b, 0xff}
}

// IsPowerOfTwo reports whether x is 1, 2, 4, 8, ...
func IsPowerOfTwo(x int) bool {
	return x > 0 && x&(x-1) == 0
}

// Shift wraps x, which may be at most one period outside [0, size), back
// into [0, size).
func Shift(x, size float32) float32 {
	if x < 0 {
		x += size
		// A tiny negative x rounds to exactly size in float32.
		if x >= size {
			return 0
		}
		return x
	}
	if x >= size {
		return x - size
	}
	return x
}
