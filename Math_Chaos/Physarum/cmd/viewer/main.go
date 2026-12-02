// Command viewer shows a Physarum simulation live in an OpenGL window, one frame per step.
//
//	go run ./cmd/viewer                    random species
//	go run ./cmd/viewer -preset network    a named preset (-h lists them)
//
// Press H in the window for the keys (the same list is printed by -h): Space new model, R
// restart, N and B or the digits switch presets, P, C, O, T and G change the colours, A toggles
// auto-level, Enter pauses, the mouse draws and erases trail, S saves a PNG, Esc or Q quit.
package main

import (
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"image"
	"image/color"
	"io"
	"math"
	"math/rand/v2"
	"os"
	"runtime"
	"strings"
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
	size    int
	agents  int
	preset  string
	species int
	seed    uint64
	steps   int
	frames  int
	palette string
	tone    string
	glow    bool
	hud     bool
	table   string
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
	fs.StringVar(&o.palette, "palette", "", "colours: random, or one of "+strings.Join(sim.PaletteNames(), ", ")+" (default: the preset's, else random)")
	fs.StringVar(&o.tone, "tone", "", "brightness curve: "+strings.Join(sim.ToneNames(), ", ")+" (default: the preset's, else gamma)")
	fs.BoolVar(&o.glow, "glow", false, "start with the glow on (key G toggles it)")
	fs.StringVar(&o.table, "table", sim.TableUniform, "attraction table of random models: uniform or gaussian (see the renderer's -table)")
	fs.BoolVar(&o.hud, "hud", true, "show the status line (key I toggles it)")
	fs.Usage = func() {
		fmt.Fprintf(stderr, "usage: viewer [options]\n\noptions:\n")
		fs.PrintDefaults()
		fmt.Fprintf(stderr, "\npresets:\n")
		for _, name := range sim.LibraryNames() {
			fmt.Fprintf(stderr, "  %-11s %s\n", name, sim.Library[name].Description)
		}
		fmt.Fprintf(stderr, "\nkeys (press H in the window for the same list):\n%s\n", helpText)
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
	if o.table != sim.TableUniform && o.table != sim.TableGaussian {
		return o, fmt.Errorf("-table must be %s or %s", sim.TableUniform, sim.TableGaussian)
	}
	if _, err := sim.ParseTone(orDefault(o.tone, "gamma")); err != nil {
		return o, err
	}
	if o.palette != "" && !strings.EqualFold(o.palette, "random") {
		if _, err := sim.NamedPalette(o.palette, 1); err != nil {
			return o, err
		}
	}
	if o.seed == 0 {
		o.seed = uint64(time.Now().UnixNano()) & (1<<53 - 1)
	}
	return o, nil
}

func orDefault(s, def string) string {
	if s == "" {
		return def
	}
	return s
}

// app is the state behind the window: the simulation and how it is drawn.
type app struct {
	opts options
	seed uint64
	// presets is the cycle of N, B and the digits; current indexes it.
	presets []string
	current int

	world *sim.World
	rng   *rand.Rand

	palette     sim.Palette
	paletteName string // "random" or a named palette
	tone        sim.Tone
	glow        bool
	autoLevel   bool

	paused   bool
	stepOnce bool
	help     bool
	hud      bool
	hint     int // frames left of the "press H" hint

	brush       int     // species painted by the left button
	brushRadius float64 // in cells
	cursorX     float64 // cursor position in cells, negative when outside the picture
	cursorY     float64
	painting    bool
	erasing     bool

	img   *image.NRGBA // the rendered trails, what S saves
	shown *image.NRGBA // img with the overlays, what is drawn
	saved int
	fps   float64
}

// newModel builds the model for the current seed and preset (or new random species) and applies
// the preset's default palette and tone unless the command line chose them.
func (a *app) newModel() error {
	preset := a.presets[a.current]
	cfg, err := sim.NewConfig(preset, a.seed, a.opts.size, a.opts.size, a.opts.agents, a.opts.species)
	if err != nil {
		return err
	}
	if preset == "" {
		if cfg, err = cfg.WithTable(a.opts.table); err != nil {
			return err
		}
	}
	world, err := sim.New(cfg)
	if err != nil {
		return err
	}
	a.world = world
	a.brush = min(a.brush, len(cfg.Species)-1)
	presetPalette, presetTone := sim.PresetStyle(preset)
	if a.opts.tone != "" {
		a.tone, _ = sim.ParseTone(a.opts.tone)
	} else {
		a.tone, _ = sim.ParseTone(orDefault(presetTone, "gamma"))
	}
	name := orDefault(a.opts.palette, presetPalette)
	if name == "" || strings.EqualFold(name, "random") {
		a.randomPalette()
	} else {
		a.namedPalette(name)
	}
	data, _ := json.MarshalIndent(cfg, "", "  ")
	fmt.Printf("model %s, seed %d:\n%s\n", presetLabel(preset), cfg.Seed, data)
	return nil
}

func (a *app) randomPalette() {
	a.palette = sim.RandomPalette(a.rng, a.world.Species())
	a.paletteName = "random"
}

func (a *app) namedPalette(name string) {
	p, err := sim.NamedPalette(name, a.world.Species())
	if err != nil {
		a.randomPalette()
		return
	}
	a.palette, a.paletteName = p, strings.ToLower(name)
}

// nextNamedPalette cycles random -> each named palette -> random.
func (a *app) nextNamedPalette() {
	names := append([]string{"random"}, sim.PaletteNames()...)
	i := 0
	for j, n := range names {
		if n == a.paletteName {
			i = j
		}
	}
	next := names[stepIndex(i, 1, len(names))]
	if next == "random" {
		a.randomPalette()
	} else {
		a.namedPalette(next)
	}
}

// selectPreset switches to entry i of the preset cycle with a fresh seed.
func (a *app) selectPreset(i int) {
	a.current = stepIndex(i, 0, len(a.presets))
	a.opts.preset = a.presets[a.current]
	a.seed++
	if err := a.newModel(); err != nil {
		fmt.Fprintln(os.Stderr, "viewer:", err)
	}
}

func (a *app) key(w *glfw.Window, key glfw.Key, _ int, action glfw.Action, mods glfw.ModifierKey) {
	if action != glfw.Press && action != glfw.Repeat {
		return
	}
	if action == glfw.Repeat && key != glfw.KeyPeriod {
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
	case glfw.KeyN, glfw.KeyRight:
		a.selectPreset(a.current + 1)
	case glfw.KeyB, glfw.KeyLeft:
		a.selectPreset(a.current - 1)
	case glfw.Key0, glfw.KeyKP0:
		a.selectPreset(0)
	case glfw.KeyEnter, glfw.KeyKPEnter:
		a.paused = !a.paused
	case glfw.KeyPeriod:
		if a.paused {
			a.stepOnce = true
		}
	case glfw.KeyP:
		a.randomPalette()
	case glfw.KeyC:
		a.nextNamedPalette()
	case glfw.KeyO:
		a.palette.ShuffleColors(a.rng)
	case glfw.KeyT:
		a.tone = a.tone.Next()
	case glfw.KeyG:
		a.glow = !a.glow
	case glfw.KeyA:
		a.autoLevel = !a.autoLevel
		fmt.Println("auto-level:", a.autoLevel)
	case glfw.KeyH, glfw.KeyF1:
		a.help = !a.help
	case glfw.KeySlash:
		if mods&glfw.ModShift != 0 { // '?'
			a.help = !a.help
		}
	case glfw.KeyI:
		a.hud = !a.hud
	case glfw.KeyTab:
		a.brush = stepIndex(a.brush, 1, a.world.Species())
	case glfw.KeyS:
		a.save()
	default:
		// The digits 1 to 9 pick presets by their number in the list.
		if key >= glfw.Key1 && key <= glfw.Key9 {
			a.selectPreset(int(key-glfw.Key1) + 1)
		} else if key >= glfw.KeyKP1 && key <= glfw.KeyKP9 {
			a.selectPreset(int(key-glfw.KeyKP1) + 1)
		}
	}
}

func (a *app) save() {
	if a.img == nil {
		return
	}
	a.saved++
	path := fmt.Sprintf("viewer-%d-%03d.png", a.seed, a.saved)
	if err := sim.SavePNG(path, a.img); err != nil {
		fmt.Fprintln(os.Stderr, "viewer:", err)
	} else {
		fmt.Println("saved", path)
	}
}

func (a *app) mouseButton(_ *glfw.Window, button glfw.MouseButton, action glfw.Action, _ glfw.ModifierKey) {
	down := action == glfw.Press
	switch button {
	case glfw.MouseButtonLeft:
		a.painting = down
	case glfw.MouseButtonRight:
		a.erasing = down
	}
}

func (a *app) scroll(_ *glfw.Window, _, dy float64) {
	a.brushRadius = clampRadius(a.brushRadius*math.Pow(1.15, dy), a.opts.size)
}

// clampRadius keeps the brush between 2 cells and an eighth of the grid.
func clampRadius(r float64, size int) float64 {
	return math.Min(math.Max(r, 2), float64(size)/8)
}

// cursorToGrid converts a cursor position in window coordinates to cells of the size x size
// grid, which is drawn on the largest centred square of the window; ok is false outside it.
func cursorToGrid(cx, cy float64, winW, winH, size int) (x, y float64, ok bool) {
	side := float64(min(winW, winH))
	if side <= 0 {
		return 0, 0, false
	}
	left, top := (float64(winW)-side)/2, (float64(winH)-side)/2
	u, v := (cx-left)/side, (cy-top)/side
	if u < 0 || u >= 1 || v < 0 || v >= 1 {
		return 0, 0, false
	}
	return u * float64(size), v * float64(size), true
}

func (a *app) cursor(w *glfw.Window, x, y float64) {
	winW, winH := w.GetSize()
	var ok bool
	a.cursorX, a.cursorY, ok = cursorToGrid(x, y, winW, winH, a.opts.size)
	if !ok {
		a.cursorX, a.cursorY = -1, -1
	}
}

// brushStep applies the pointer to the world: trail of the brush species under the left button,
// erasing under the right one.
func (a *app) brushStep() {
	if a.cursorX < 0 {
		return
	}
	if a.painting {
		a.world.Paint(a.cursorX, a.cursorY, a.brushRadius, a.brush, 12*a.world.MeanTrail(a.brush))
	}
	if a.erasing {
		a.world.Erase(a.cursorX, a.cursorY, a.brushRadius)
	}
}

func (a *app) style() sim.Style {
	st := sim.Style{Palette: a.palette, Tone: a.tone}
	if a.autoLevel {
		st.Levels = a.world.AutoLevels()
	} else {
		st.Levels = a.world.FixedLevels()
	}
	if a.glow {
		st.Glow = 1
	}
	return st
}

// overlay returns the picture with the brush outline, the status line and the help drawn on it.
func (a *app) overlay() *image.NRGBA {
	scale := max(1, a.opts.size/256)
	if !a.help && !a.hud && a.hint <= 0 && a.cursorX < 0 {
		return a.img
	}
	if a.shown == nil || a.shown.Rect != a.img.Rect {
		a.shown = image.NewNRGBA(a.img.Rect)
	}
	copy(a.shown.Pix, a.img.Pix)
	if a.cursorX >= 0 {
		drawRing(a.shown, a.cursorX, a.cursorY, a.brushRadius, a.brushColor())
	}
	fg := color.NRGBA{235, 235, 235, 255}
	margin := 4 * scale
	if a.help {
		hs := fitScale(helpText, a.shown.Rect.Dx(), scale)
		drawPanel(a.shown, 4*hs, 4*hs, hs, helpText, fg)
	} else {
		if a.hud {
			drawPanel(a.shown, margin, margin, scale,
				statusLine(a.presets[a.current], a.seed, a.world.Steps, a.fps, a.paused, a.paletteName, a.tone, a.glow, a.brush), fg)
		}
		if a.hint > 0 {
			text := "PRESS H FOR HELP"
			_, th := textSize(text, scale)
			drawPanel(a.shown, margin, a.shown.Rect.Dy()-th-4*scale-margin, scale, text, fg)
		}
	}
	return a.shown
}

// brushColor is the colour of the brush outline: the colour of the species being painted.
func (a *app) brushColor() color.NRGBA {
	c := a.palette.Colors[a.brush%len(a.palette.Colors)]
	return color.NRGBA{uint8(255 * c.R), uint8(255 * c.G), uint8(255 * c.B), 255}
}

// drawRing draws a one-pixel circle of radius r cells around (x, y), wrapping around the torus.
func drawRing(img *image.NRGBA, x, y, r float64, c color.NRGBA) {
	w, h := img.Rect.Dx(), img.Rect.Dy()
	n := max(24, int(2*math.Pi*r))
	for i := range n {
		a := 2 * math.Pi * float64(i) / float64(n)
		px := ((int(x+r*math.Cos(a)) % w) + w) % w
		py := ((int(y+r*math.Sin(a)) % h) + h) % h
		copy(img.Pix[py*img.Stride+4*px:], []uint8{c.R, c.G, c.B, 255})
	}
}

// draw uploads the picture as a texture and stretches it over the largest centred square of the
// framebuffer (the framebuffer, not the window, so that HiDPI screens get every pixel).
func (a *app) draw(fbWidth, fbHeight int) {
	a.img = a.world.RenderStyle(a.style(), a.img)
	pic := a.overlay()
	b := pic.Rect
	gl.TexImage2D(gl.TEXTURE_2D, 0, gl.RGBA, int32(b.Dx()), int32(b.Dy()), 0, gl.RGBA, gl.UNSIGNED_BYTE,
		gl.Ptr(pic.Pix))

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
	a := &app{
		opts: opts, seed: opts.seed, rng: rand.New(rand.NewPCG(opts.seed, 0x7a11e77e)),
		presets: presetCycle(), autoLevel: true, glow: opts.glow, hud: opts.hud, hint: 240,
		brushRadius: math.Max(4, float64(opts.size)/32), cursorX: -1, cursorY: -1,
	}
	for i, name := range a.presets {
		if name == opts.preset {
			a.current = i
		}
	}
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
	window.SetMouseButtonCallback(a.mouseButton)
	window.SetScrollCallback(a.scroll)
	window.SetCursorPosCallback(a.cursor)

	var texture uint32
	gl.GenTextures(1, &texture)
	gl.BindTexture(gl.TEXTURE_2D, texture)
	gl.TexParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
	gl.TexParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
	gl.PixelStorei(gl.UNPACK_ALIGNMENT, 1)

	total, frames, last := 0, 0, time.Now()
	for !window.ShouldClose() {
		a.brushStep()
		if !a.paused || a.stepOnce {
			for range opts.steps {
				a.world.Advance()
			}
			a.stepOnce = false
		}
		a.hint = max(0, a.hint-1)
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
			a.fps = float64(frames) / time.Since(last).Seconds()
			window.SetTitle(fmt.Sprintf("Physarum - %s - seed %d - step %d - %.0f fps", presetLabel(a.presets[a.current]),
				a.seed, a.world.Steps, a.fps))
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
