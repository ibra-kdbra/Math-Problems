function pattern = lenia_pattern(entry)
% LENIA_PATTERN  The cells of a catalogue entry as a rows x cols matrix with values in [0, 1].
  bytes = double(matlab.net.base64decode(entry.cells));
  if numel(bytes) ~= entry.rows * entry.cols
    error('lenia_pattern: %s holds %d cells, expected %d x %d', entry.id, numel(bytes), entry.rows, entry.cols);
  end
  pattern = reshape(bytes, entry.cols, entry.rows).' / 255;
end
