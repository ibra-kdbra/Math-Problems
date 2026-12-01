// Benchmarks of one simulation step at the viewer's size: go test ./sim -run xxx -bench Step -benchtime 20x

package sim

import (
	"syscall"
	"testing"
)

// cpuSeconds is the CPU time (user + system, all threads) used by the process so far; unlike wall
// time it does not grow when other programs share the machine.
func cpuSeconds() float64 {
	var r syscall.Rusage
	_ = syscall.Getrusage(syscall.RUSAGE_SELF, &r)
	return float64(r.Utime.Sec+r.Stime.Sec) + float64(r.Utime.Usec+r.Stime.Usec)/1e6
}

func benchStep(b *testing.B, preset string, size, agents, species int) {
	cfg, err := NewConfig(preset, 7, size, size, agents, species)
	if err != nil {
		b.Fatal(err)
	}
	w, err := New(cfg)
	if err != nil {
		b.Fatal(err)
	}
	for range 30 { // let the trails form
		w.Advance()
	}
	b.ResetTimer()
	start := cpuSeconds()
	for i := 0; i < b.N; i++ {
		w.Advance()
	}
	b.ReportMetric((cpuSeconds()-start)*1000/float64(b.N), "cpu-ms/step")
}

func BenchmarkStep1MNetwork(b *testing.B) { benchStep(b, "network", 512, 1<<20, 0) }
func BenchmarkStep1MWeave(b *testing.B)   { benchStep(b, "weave", 512, 1<<20, 0) }
func BenchmarkStep1MRandom4(b *testing.B) { benchStep(b, "", 512, 1<<20, 4) }
