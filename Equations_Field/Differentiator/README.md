# Equation differentiator & article generator

## Description & Purpose

The program differentiates given equation and exports the result as a scientific article.

## Building

Install necessary packages (ubuntu) *(will install espeak and graphviz)*:

`...# make install`

Compile the project (linux):

`...# make`

Clean the project (linux):

`...# make clean`

Differentiate the equation (linux):

`...# make run ARGS="equation_source.math"`

Remove build folders (linux):

`...# make rmbld`

Return project to its original state:

`...# make rm`

## Origin and licence

This project is [Sigmarik/differentiator](https://github.com/Sigmarik/differentiator) by Ilya Kudryashov,
included under the MIT licence in [`LICENSE`](LICENSE). Local changes: the `Makefile` and this README.
