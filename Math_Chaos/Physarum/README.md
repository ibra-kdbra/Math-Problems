# Physarum Transport Networks

![Example](./images/black_gold.png)

This is a particle-based simulation inspired by the _Physarum polycephalum_
slime mold.

Details about the algorithm can be found on Sage Jenson's excellent [webpage](https://sagejenson.com/physarum)

The algorithm is surprisingly simple given how complex its outputs appear.
That's the magic of generative algorithms!

## Usage

    go run cmd/physarum/main.go

## Examples

## Origin and licence

The code in this directory is [fogleman/physarum](https://github.com/fogleman/physarum) by Michael Fogleman
(commit `704dda7`, December 2020). It is included under the MIT licence in [`LICENSE.md`](LICENSE.md),
which applies to this directory.

The model follows Sage Jenson's [Physarum write-up](https://sagejenson.com/physarum), which builds on
Jeff Jones, *Characteristics of Pattern Formation and Evolution in Approximations of Physarum Transport
Networks*, Artificial Life 16(2), 2010.
