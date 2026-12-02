# Security policy

## Educational code: do not use it to protect real data

Everything under [`Security_Algorithms/`](Security_Algorithms) and [`Encoder_Decoder/`](Encoder_Decoder) exists to
explain how algorithms and protocols work. None of it has been audited, and some of it is known to be unsafe
(for example textbook RSA, non-constant-time code and simplified key generation; see the issues labelled
`type: security`). Use a maintained library such as libsodium, OpenSSL or the cryptography package for any real
use.

## Reporting a vulnerability

Report vulnerabilities privately through GitHub:
[Security → Report a vulnerability](https://github.com/ibra-kdbra/Math-Problems/security/advisories/new).
Please include the project, the affected file, and steps or an input that reproduces the problem.

Expect an acknowledgement within a week. Confirmed problems are fixed on the `dev` branch and released to `main`;
reporters are credited unless they prefer otherwise.

## Scope

In scope: memory-safety bugs in native code, parsers that crash or misbehave on malformed input, injection in the
browser projects and the documentation site, and anything in the build or CI configuration that could run
untrusted code.

Out of scope: the documented weaknesses of the educational cryptography above, unless the documentation fails to
state them.
