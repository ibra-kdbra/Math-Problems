package sim

// Field is a scalar map on a toroidal width x height grid, stored row by row.
type Field struct {
	W, H int
	V    []float32
}

// NewField returns a zero field.
func NewField(w, h int) Field {
	return Field{W: w, H: h, V: make([]float32, w*h)}
}

// Sum is the total of all cells (in float64, to keep rounding out of conservation checks).
func (f Field) Sum() float64 {
	var s float64
	for _, v := range f.V {
		s += float64(v)
	}
	return s
}

// cellIndex maps a coordinate in [-n, 2n) to its cell in [0, n), wrapping around the torus.
// Adding n first makes the value positive, so the conversion truncates towards -infinity.
func cellIndex(v float32, n int) int {
	i := int(v + float32(n))
	for i >= n {
		i -= n
	}
	return i
}

// At samples the cell containing (x, y); coordinates may lie up to one grid size outside.
func (f Field) At(x, y float32) float32 {
	return f.V[cellIndex(y, f.H)*f.W+cellIndex(x, f.W)]
}

// wrap brings a coordinate that left [0, size) by less than size back onto the torus. Adding
// size to a tiny negative number can round to exactly size in float32, which is mapped to 0.
func wrap(v, size float32) float32 {
	if v < 0 {
		v += size
	} else if v >= size {
		v -= size
	}
	if v >= size || v < 0 {
		v = 0
	}
	return v
}

// boxRows writes into dst the horizontal moving average of src over 2r+1 cells (wrapping at the
// edges), times scale, for rows [y0, y1).
func boxRows(src, dst []float32, w, y0, y1, r int, scale float32) {
	m := float64(scale) / float64(2*r+1)
	for y := y0; y < y1; y++ {
		row := src[y*w : (y+1)*w]
		out := dst[y*w : (y+1)*w]
		var sum float64 // float64 so that sliding the window does not accumulate rounding error
		for k := -r; k <= r; k++ {
			sum += float64(row[((k%w)+w)%w])
		}
		for x := 0; x < w; x++ {
			out[x] = float32(sum * m)
			// Slide the window one cell to the right. 2r+1 <= w, so one conditional shift
			// brings each index back into range (no division in the loop).
			in, gone := x+r+1, x-r
			if in >= w {
				in -= w
			}
			if gone < 0 {
				gone += w
			}
			sum += float64(row[in]) - float64(row[gone])
		}
	}
}

// boxColumns writes into dst the vertical moving average of src over 2r+1 rows (wrapping),
// times scale, for output rows [y0, y1). It keeps a running sum per column and walks down the
// rows, so memory is read row by row.
func boxColumns(src, dst []float32, w, h, y0, y1, r int, scale float32, sum []float64) {
	m := float64(scale) / float64(2*r+1)
	row := func(y int) []float32 {
		y = ((y % h) + h) % h
		return src[y*w : (y+1)*w]
	}
	clear(sum)
	for k := -r; k <= r; k++ {
		for x, v := range row(y0 + k) {
			sum[x] += float64(v)
		}
	}
	for y := y0; y < y1; y++ {
		out := dst[y*w : (y+1)*w]
		for x := range out {
			out[x] = float32(sum[x] * m)
		}
		if y+1 < y1 {
			in, gone := row(y+r+1), row(y-r)
			for x := range sum {
				sum[x] += float64(in[x]) - float64(gone[x])
			}
		}
	}
}
