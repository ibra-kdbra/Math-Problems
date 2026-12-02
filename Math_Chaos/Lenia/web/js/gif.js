// A small animated GIF (GIF89a) writer for palette images: every frame is an array of indices into
// one global 256-colour table, which suits a colour-mapped scalar field exactly (no quantisation).
//
// Pixel data is compressed with variable-width LZW: codes start 9 bits wide (8-bit symbols plus the
// clear and end codes), grow by one bit whenever the next free code no longer fits, and the table
// is reset with a clear code once all 4096 twelve-bit codes are taken. Codes are packed least
// significant bit first and written in sub-blocks of at most 255 bytes.
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.LeniaGif = api;
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const MAX_CODE = 4095;

    class ByteSink {
        constructor(capacity = 1 << 16) {
            this.bytes = new Uint8Array(capacity);
            this.length = 0;
        }

        push(b) {
            if (this.length === this.bytes.length) {
                const bigger = new Uint8Array(this.bytes.length * 2);
                bigger.set(this.bytes);
                this.bytes = bigger;
            }
            this.bytes[this.length++] = b;
        }

        pushAll(list) {
            for (const b of list) this.push(b);
        }

        word(v) {
            this.push(v & 0xff);
            this.push((v >> 8) & 0xff);
        }

        text(s) {
            for (let i = 0; i < s.length; i++) this.push(s.charCodeAt(i));
        }

        result() {
            return this.bytes.slice(0, this.length);
        }
    }

    // LZW-compress symbols (each < 2^minBits) into a packed byte stream.
    function lzwEncode(symbols, minBits = 8) {
        const clear = 1 << minBits;
        const end = clear + 1;
        const out = new ByteSink(symbols.length + 64);
        let acc = 0;
        let accBits = 0;
        let width = minBits + 1;
        const emit = (code) => {
            acc |= code << accBits;
            accBits += width;
            while (accBits >= 8) {
                out.push(acc & 0xff);
                acc >>>= 8;
                accBits -= 8;
            }
        };

        let table = new Map(); // (prefix code << 8 | symbol) -> code
        let next = end + 1;
        emit(clear);
        if (symbols.length === 0) {
            emit(end);
        } else {
            let prefix = symbols[0];
            for (let i = 1; i < symbols.length; i++) {
                const s = symbols[i];
                const key = (prefix << 8) | s;
                const known = table.get(key);
                if (known !== undefined) {
                    prefix = known;
                    continue;
                }
                emit(prefix);
                if (next <= MAX_CODE) {
                    table.set(key, next++);
                    if (next > 1 << width && width < 12) width++;
                } else {
                    emit(clear);
                    table = new Map();
                    next = end + 1;
                    width = minBits + 1;
                }
                prefix = s;
            }
            emit(prefix);
            emit(end);
        }
        if (accBits > 0) out.push(acc & 0xff);
        return out.result();
    }

    class GifEncoder {
        // palette: 768 bytes (256 RGB triples). delay: centiseconds per frame. loop: 0 = forever.
        constructor(width, height, palette, { delay = 4, loop = 0 } = {}) {
            if (palette.length !== 768) throw new RangeError('the palette must hold 256 RGB colours');
            this.width = width;
            this.height = height;
            this.delay = delay;
            this.frames = 0;
            const sink = (this.sink = new ByteSink());
            sink.text('GIF89a');
            sink.word(width);
            sink.word(height);
            sink.push(0xf7); // global colour table present, 8 bits per channel, 2^(7+1) entries
            sink.push(0); // background colour index
            sink.push(0); // square pixels
            sink.pushAll(palette);
            // Application extension that makes viewers repeat the animation.
            sink.pushAll([0x21, 0xff, 11]);
            sink.text('NETSCAPE2.0');
            sink.pushAll([3, 1]);
            sink.word(loop);
            sink.push(0);
        }

        addFrame(indices) {
            if (indices.length !== this.width * this.height) throw new RangeError('frame size does not match');
            const sink = this.sink;
            // Graphic control extension: no transparency, frame delay.
            sink.pushAll([0x21, 0xf9, 4, 0x04]);
            sink.word(this.delay);
            sink.pushAll([0, 0]);
            // Image descriptor covering the whole screen, no local colour table.
            sink.push(0x2c);
            sink.word(0);
            sink.word(0);
            sink.word(this.width);
            sink.word(this.height);
            sink.push(0);
            sink.push(8); // LZW minimum code size
            const data = lzwEncode(indices, 8);
            for (let i = 0; i < data.length; i += 255) {
                const n = Math.min(255, data.length - i);
                sink.push(n);
                sink.pushAll(data.subarray(i, i + n));
            }
            sink.push(0);
            this.frames++;
        }

        finish() {
            this.sink.push(0x3b);
            return this.sink.result();
        }
    }

    return { GifEncoder, lzwEncode };
});
