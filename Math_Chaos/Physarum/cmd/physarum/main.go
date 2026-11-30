package main

import (
	"log"
	_ "net/http/pprof"

	"github.com/ibra-kdbra/Math-Problems/Math_Chaos/Physarum/pkg/physarum"
)

func main() {
	// go func() {
	// 	log.Println(http.ListenAndServe("localhost:6060", nil))
	// }()

	// Since Go 1.20 the global math/rand source is seeded randomly at
	// startup, so every run produces new configurations without rand.Seed.

	if err := physarum.Run(); err != nil {
		log.Fatal(err)
	}
}
