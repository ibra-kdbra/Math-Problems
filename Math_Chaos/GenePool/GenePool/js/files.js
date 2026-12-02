// Saving and loading files in the browser: downloads through a Blob, and reading a file the user chose, with a
// size limit and JSON parsing. The contents are validated by validate.js before anything uses them.
(function (root, factory) {
    'use strict';
    if (typeof module === 'object' && module.exports) {
        module.exports = factory(require);
    } else {
        const ns = (root.GenePool = root.GenePool || {});
        Object.assign(ns, factory(() => ns));
    }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (load) {
    'use strict';
    const { parseJson, LIMITS } = load('./validate.js');

    // A file name made of letters, digits, dots, hyphens and underscores only, at most `max` characters.
    function safeName(text, max = 24) {
        return String(text).replace(/[^\w.-]+/g, '_').slice(0, max);
    }

    function download(name, text, type = 'application/json') {
        const url = URL.createObjectURL(new Blob([text], { type }));
        const a = document.createElement('a');
        a.href = url;
        a.download = name;
        document.body.append(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
    }

    // Read the file chosen in an <input type="file"> and pass the parsed JSON to `use(data, name)`. Errors
    // (too large, not JSON, rejected by `use`) go to `onError(message, name)`.
    function readJsonFile(input, use, onError) {
        const file = input.files && input.files[0];
        input.value = '';
        if (!file) return;
        const name = file.name.slice(0, 80);
        if (file.size > LIMITS.fileBytes) {
            onError(`${name} is larger than ${LIMITS.fileBytes >> 20} MB`, name);
            return;
        }
        file.text().then((text) => use(parseJson(text, name), name))
            .catch((err) => onError(err.message, name));
    }

    return { safeName, download, readJsonFile };
});
