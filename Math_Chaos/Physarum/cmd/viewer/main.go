// Command viewer shows a Physarum simulation live in an OpenGL window, one frame per step.
//
//	go run ./cmd/viewer                    random species
//	go run ./cmd/viewer -preset network    a named preset (-h lists them)
//
// Keys: Space new model, R restart from new random positions, P new palette, O shuffle
// colours, A auto-level on/off, S save a PNG, Esc or Q quit.
package main

import (
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"image"
	"io"
	"math/rand/v2"
	"os"
	"runtime"
	"time"

	"github.com/go-gl/gl/v2.1/gl"
	"github.com/go-gl/glfw/v3.3/glfw"

	"github.com/ibra-kdbra/Math-Problems/Math_Chaos/Physarum/sim"
)

func init() {
	// GLFW and OpenGL calls must come from the main thread.
	runtime.LockOSThread()
}

type options struct {
	size     int
	agents   int
	preset   string
	species  int
	seed     uint64
	steps    int
	frames   int
	describe bool
}

func parseOptions(args []string, stderr io.Writer) (options, error) {
	var o options
	fs := flag.NewFlagSet("viewer", flag.ContinueOnError)
	fs.SetOutput(stderr)
	fs.IntVar(&o.size, "size", 512, "grid size in cells (the window starts at this size)")
	fs.IntVar(&o.agents, "agents", 1<<20, "number of agents")
	fs.StringVar(&o.preset, "preset", "", "named preset instead of random species (see the list below)")
	fs.IntVar(&o.species, "species", 0, "number of random species, 1 to 8 (0: random 2 to 5)")
	fs.Uint64Var(&o.seed, "seed", 0, "random seed of the first model (0: from the clock)")
	fs.IntVar(&o.steps, "steps", 1, "simulation steps per displayed frame")
	fs.IntVar(&o.frames, "frames", 0, "quit after this many frames (0: run until the window is closed)")
	fs.Usage = func() {
		fmt.Fprintf(stderr, "usage: viewer [options]\n\noptions:\n")
		fs.PrintDefaults()
		fmt.Fprintf(stderr, "\npresets:\n")
		for _, name := range sim.LibraryNames() {
			fmt.Fprintf(stderr, "  %-11s %s\n", name, sim.Library[name].Description)
		}
		fmt.Fprintf(stderr, "\nkeys: Space new model, R restart from new positions, P new palette, O shuffle colours,\n"+
			"      A auto-level on/off, S save a PNG, Esc or Q quit\n")
	}
	if err := fs.Parse(args); err != nil {
		return o, err
	}
	if fs.NArg() > 0 {
		return o, fmt.Errorf("unexpected argument %q", fs.Arg(0))
	}
	if o.steps < 1 || o.frames < 0 {
		return o, errors.New("-steps must be at least 1 and -frames not negative")
	}
	if o.preset != "" {
		if _, ok := sim.Library[o.preset]; !ok {
			return o, fmt.Errorf("unknown preset %q (see -h)", o.preset)
		}
	}
	if o.seed == 0 {
		o.seed = uint64(time.Now().UnixNano()) & (1<<53 - 1)
	}
	return o, nil
}

// app is the state behind the window: the simulation and how it is drawn.
type app struct {
	opts      options
	seed      uint64
	world     *sim.World
	palette   sim.Palette
	rng       *rand.Rand
	autoLevel bool
	img       *image.NRGBA
	saved     int
}

// newModel builds the model for the current seed: the preset or new random species, and a
// new palette.
func (a *app) newModel() error {
	cfg, err := sim.NewConfig(a.opts.preset, a.seed, a.opts.size, a.opts.size, a.opts.agents, a.opts.species)
	if err != nil {
		return err
	}
	world, err := sim.New(cfg)
	if err != nil {
		return err
	}
	a.world = world
	a.palette = sim.RandomPalette(a.rng, len(cfg.Species))
	data, _ := json.MarshalIndent(cfg, "", "  ")
	name := a.opts.preset
	if name == "" {
		name = "random"
	}
	fmt.Printf("model %s, seed %d:\n%s\n", name, cfg.Seed, data)
	return nil
}

func (a *app) key(w *glfw.Window, key glfw.Key, _ int, action glfw.Action, _ glfw.ModifierKey) {
	if action != glfw.Press {
		return
	}
	switch key {
	case glfw.KeyEscape, glfw.KeyQ:
		w.SetShouldClose(true)
	case glfw.KeySpace:
		a.seed++
		if err := a.newModel(); err != nil {
			fmt.Fprintln(os.Stderr, "viewer:", err)
		}
	case glfw.KeyR:
		seed := a.rng.Uint64() & (1<<53 - 1)
		a.world.Reseed(seed)
		fmt.Printf("restarted with agents placed from seed %d\n", seed)
	case glfw.KeyP:
		a.palette = sim.RandomPalette(a.rng, a.world.Species())
	case glfw.KeyO:
		a.palette.ShuffleColors(a.rng)
	case glfw.KeyA:
		a.autoLevel = !a.autoLevel
		fmt.Println("auto-level:", a.autoLevel)
	case glfw.KeyS:
		a.saved++
		path := fmt.Sprintf("viewer-%d-%03d.png", a.seed, a.saved)
		if err := sim.SavePNG(path, a.img); err != nil {
			fmt.Fprintln(os.Stderr, "viewer:", err)
		} else {
			fmt.Println("saved", path)
		}
	}
}

func (a *app) levels() []sim.Levels {
	if a.autoLevel {
		return a.world.AutoLevels()
	}
	return a.world.FixedLevels()
}

// draw uploads the rendered trails as a texture and stretches it over the largest centred square
// of the framebuffer.
func (a *app) draw(fbWidth, fbHeight int) {
	a.img = a.world.Render(a.palette, a.levels(), a.img)
	b := a.img.Rect
	gl.TexImage2D(gl.TEXTURE_2D, 0, gl.RGBA, int32(b.Dx()), int32(b.Dy()), 0, gl.RGBA, gl.UNSIGNED_BYTE,
		gl.Ptr(a.img.Pix))

	side := min(fbWidth, fbHeight)
	gl.Viewport(0, 0, int32(fbWidth), int32(fbHeight))
	gl.ClearColor(0, 0, 0, 1)
	gl.Clear(gl.COLOR_BUFFER_BIT)
	gl.Viewport(int32((fbWidth-side)/2), int32((fbHeight-side)/2), int32(side), int32(side))
	gl.Enable(gl.TEXTURE_2D)
	gl.Begin(gl.QUADS)
	// Image row 0 is the top row; texture coordinate t = 0 is the first uploaded row.
	gl.TexCoord2f(0, 1)
	gl.Vertex2f(-1, -1)
	gl.TexCoord2f(1, 1)
	gl.Vertex2f(1, -1)
	gl.TexCoord2f(1, 0)
	gl.Vertex2f(1, 1)
	gl.TexCoord2f(0, 0)
	gl.Vertex2f(-1, 1)
	gl.End()
}

func run() error {
	opts, err := parseOptions(os.Args[1:], os.Stderr)
	if errors.Is(err, flag.ErrHelp) {
		return nil
	}
	if err != nil {
		return err
	}
	a := &app{opts: opts, seed: opts.seed, rng: rand.New(rand.NewPCG(opts.seed, 0x7a11e77e)), autoLevel: true}
	if err := a.newModel(); err != nil {
		return err
	}

	if err := glfw.Init(); err != nil {
		return fmt.Errorf("initialising GLFW: %w", err)
	}
	defer glfw.Terminate()
	glfw.WindowHint(glfw.ContextVersionMajor, 2)
	glfw.WindowHint(glfw.ContextVersionMinor, 1)
	window, err := glfw.CreateWindow(opts.size, opts.size, "Physarum", nil, nil)
	if err != nil {
		return fmt.Errorf("opening a window: %w", err)
	}
	window.MakeContextCurrent()
	glfw.SwapInterval(1)
	if err := gl.Init(); err != nil {
		return fmt.Errorf("initialising OpenGL: %w", err)
	}
	window.SetKeyCallback(a.key)

	var texture uint32
	gl.GenTextures(1, &texture)
	gl.BindTexture(gl.TEXTURE_2D, texture)
	gl.TexParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
	gl.TexParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
	gl.PixelStorei(gl.UNPACK_ALIGNMENT, 1)

	total, frames, last := 0, 0, time.Now()
	for !window.ShouldClose() {
		for range opts.steps {
			a.world.Advance()
		}
		fbWidth, fbHeight := window.GetFramebufferSize()
		a.draw(fbWidth, fbHeight)
		window.SwapBuffers()
		glfw.PollEvents()

		total++
		if opts.frames > 0 && total >= opts.frames {
			fmt.Printf("%d frames shown, step %d\n", total, a.world.Steps)
			break
		}
		frames++
		if time.Since(last) >= time.Second {
			window.SetTitle(fmt.Sprintf("Physarum - seed %d - step %d - %.0f fps", a.seed, a.world.Steps,
				float64(frames)/time.Since(last).Seconds()))
			frames, last = 0, time.Now()
		}
	}
	return nil
}

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, "viewer:", err)
		os.Exit(1)
	}
}
