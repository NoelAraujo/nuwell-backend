package main

import (
    "fmt"
    "math"
)

func main() {
    // Comentário de linha simples em Go
    fmt.Println("Olá, Universo")

    /*
      Comentário multilinha em Go
      Terceira lei de Kepler: T = a^1.5
    */
    aUa := 9.537
    fmt.Println("Saturno: período de", math.Pow(aUa, 1.5), "anos")
}
