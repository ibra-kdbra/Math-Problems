package main

import (
	"fmt"
	"strings"

	"github.com/ibra-kdbra/Math-Problems/Math_Chaos/Physarum/sim"
)

// helpText is the key reference shown by the help overlay and by -h.
const helpText = `PHYSARUM VIEWER

MODEL
  SPACE      NEW MODEL (NEW SEED)
  R          RESTART FROM NEW POSITIONS
  N  RIGHT   NEXT PRESET
  B  LEFT    PREVIOUS PRESET
  0-9        RANDOM / PRESET BY NUMBER
  ENTER      PAUSE OR RESUME
  .          ONE STEP WHILE PAUSED

LOOK
  P          NEW RANDOM PALETTE
  C          NEXT NAMED PALETTE
  O          SHUFFLE THE COLOURS
  T          NEXT TONE CURVE
  G          GLOW ON OR OFF
  A          AUTO-LEVEL ON OR OFF

MOUSE
  LEFT       DRAW TRAIL (ATTRACTS)
  RIGHT      ERASE TRAIL (REPELS)
  WHEEL      BRUSH SIZE
  TAB        BRUSH SPECIES

OTHER
  I          STATUS LINE ON OR OFF
  S          SAVE A PNG
  H  F1  ?   THIS HELP
  Q  ESC     QUIT`

// presetCycle lists what N, B and the digit keys choose from: random species first, then the
// presets in alphabetical order.
func presetCycle() []string {
	return append([]string{""}, sim.LibraryNames()...)
}

// presetLabel is the name shown for an entry of the cycle.
func presetLabel(name string) string {
	if name == "" {
		return "random"
	}
	return name
}

// stepIndex returns the index in a cycle of n entries reached from i by delta (wrapping).
func stepIndex(i, delta, n int) int {
	return ((i+delta)%n + n) % n
}

// statusLine describes the state in one line of the status display.
func statusLine(preset string, seed uint64, step int, fps float64, paused bool, palette string, tone sim.Tone, glow bool, brush int) string {
	var b strings.Builder
	fmt.Fprintf(&b, "%s  SEED %d  STEP %d  %.0f FPS", strings.ToUpper(presetLabel(preset)), seed, step, fps)
	if paused {
		b.WriteString("  PAUSED")
	}
	fmt.Fprintf(&b, "\nPALETTE %s  TONE %s", strings.ToUpper(palette), strings.ToUpper(tone.String()))
	if glow {
		b.WriteString("  GLOW")
	}
	fmt.Fprintf(&b, "  BRUSH %d", brush+1)
	return b.String()
}
