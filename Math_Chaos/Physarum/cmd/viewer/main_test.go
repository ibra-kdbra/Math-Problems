package main

import (
	"errors"
	"flag"
	"io"
	"testing"
)

func TestParseOptions(t *testing.T) {
	o, err := parseOptions(nil, io.Discard)
	if err != nil {
		t.Fatal(err)
	}
	if o.size != 512 || o.agents != 1<<20 || o.steps != 1 || o.frames != 0 || o.preset != "" || o.seed == 0 {
		t.Errorf("defaults: %+v", o)
	}
	o, err = parseOptions([]string{"-preset", "network", "-seed", "42", "-frames", "10", "-size", "256"}, io.Discard)
	if err != nil || o.preset != "network" || o.seed != 42 || o.frames != 10 || o.size != 256 {
		t.Errorf("parsed %+v, %v", o, err)
	}
	for _, bad := range [][]string{
		{"-preset", "no-such-preset"},
		{"-steps", "0"},
		{"-frames", "-1"},
		{"extra"},
		{"-unknown"},
	} {
		if _, err := parseOptions(bad, io.Discard); err == nil {
			t.Errorf("%v accepted", bad)
		}
	}
	if _, err := parseOptions([]string{"-h"}, io.Discard); !errors.Is(err, flag.ErrHelp) {
		t.Errorf("-h: %v, want flag.ErrHelp", err)
	}
}
