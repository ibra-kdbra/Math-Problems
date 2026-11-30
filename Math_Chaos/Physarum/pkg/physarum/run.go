package physarum

import (
	"fmt"
	"image/png"
	"math/rand"
	"os"
	"time"
)

const (
	width      = 1024
	height     = 1024
	particles  = 1 << 22
	iterations = 400
	blurRadius = 1
	blurPasses = 2
	zoomFactor = 1
)

// one runs the model for the given number of iterations and writes the
// result to path.
func one(model *Model, iterations int, path string) error {
	fmt.Println()
	fmt.Println(path)
	fmt.Println(len(model.Particles), "particles")
	PrintConfigs(model.Configs, model.AttractionTable)
	SummarizeConfigs(model.Configs)
	for i := 0; i < iterations; i++ {
		model.Step()
	}
	palette := RandomPalette()
	im := Image(model.W, model.H, model.Data(), palette, 0, 0, 1/2.2)
	if err := SavePNG(path, im, png.DefaultCompression); err != nil {
		return fmt.Errorf("save %s: %w", path, err)
	}
	return nil
}

// frames steps the model forever and writes every rate-th step to
// frameNNNNNNNN.png. It returns the first error from writing a frame.
func frames(model *Model, rate int) error {
	palette := RandomPalette()

	saveImage := func(path string, w, h int, grids [][]float32, ch chan<- error) {
		max := particles / float32(width*height) * 20
		im := Image(w, h, grids, palette, 0, max, 1/2.2)
		if err := SavePNG(path, im, png.BestSpeed); err != nil {
			ch <- fmt.Errorf("save %s: %w", path, err)
			return
		}
		ch <- nil
	}

	ch := make(chan error, 1)
	ch <- nil
	for i := 0; ; i++ {
		fmt.Println(i)
		model.Step()
		if i%rate == 0 {
			if err := <-ch; err != nil {
				return err
			}
			path := fmt.Sprintf("frame%08d.png", i/rate)
			go saveImage(path, model.W, model.H, model.Data(), ch)
		}
	}
}

// checkWritable fails early, before minutes of simulation, when files cannot
// be created in dir.
func checkWritable(dir string) error {
	f, err := os.CreateTemp(dir, ".physarum-write-test-*")
	if err != nil {
		return fmt.Errorf("output directory is not writable: %w", err)
	}
	name := f.Name()
	f.Close()
	return os.Remove(name)
}

// Run renders random models forever, writing each one to out<timestamp>.png
// in the current directory. It only returns when an image cannot be written.
func Run() error {
	if err := checkWritable("."); err != nil {
		return err
	}

	if false {
		n := 2 + rand.Intn(4)
		configs := RandomConfigs(n)
		table := RandomAttractionTable(n)
		model := NewModel(
			width, height, particles, blurRadius, blurPasses, zoomFactor,
			configs, table)
		return frames(model, 3)
	}

	for {
		n := 2 + rand.Intn(4)
		configs := RandomConfigs(n)
		table := RandomAttractionTable(n)
		model := NewModel(
			width, height, particles, blurRadius, blurPasses, zoomFactor,
			configs, table)
		start := time.Now()
		now := time.Now().UTC().UnixNano() / 1000
		path := fmt.Sprintf("out%d.png", now)
		if err := one(model, iterations, path); err != nil {
			return err
		}
		fmt.Println(time.Since(start))
	}
}
