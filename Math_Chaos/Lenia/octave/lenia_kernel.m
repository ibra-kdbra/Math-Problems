function spectrum = lenia_kernel(rule, side)
% LENIA_KERNEL  Fourier transform of the normalised kernel on a side x side torus.
%
%   The kernel is laid out with its centre on cell (1, 1). It is symmetric under d -> -d, so its
%   transform is real. rule.kernel is 'polynomial', 'exponential', 'rectangle' or 'life' (the 3 x 3
%   Game of Life neighbourhood: neighbours 1, the cell itself 0.5).
  offsets = [0:floor(side / 2), -ceil(side / 2) + 1:-1];
  [dx, dy] = meshgrid(offsets, offsets);
  if strcmp(rule.kernel, 'life')
    kernel = double(max(abs(dx), abs(dy)) <= 1);
    kernel(dx == 0 & dy == 0) = 0.5;
  else
    r = sqrt(dx .^ 2 + dy .^ 2) / rule.radius;
    kernel = ring_kernel(r, rule.peaks(:).', rule.kernel);
  end
  total = sum(kernel(:));
  if total <= 0
    error('lenia_kernel: the kernel has no weight');
  end
  spectrum = real(fft2(kernel / total));
end

function k = ring_kernel(r, peaks, shape)
  % One copy of the core per ring, rings of equal width, zero for r >= 1.
  rings = numel(peaks);
  index = min(floor(rings * r), rings - 1);
  local = rings * r - index;
  switch shape
    case 'polynomial'
      core = (4 * local .* (1 - local)) .^ 4;
    case 'exponential'
      inside = local > 0 & local < 1;
      core = zeros(size(local));
      core(inside) = exp(4 - 1 ./ (local(inside) .* (1 - local(inside))));
    case 'rectangle'
      core = double(local >= 0.25 & local <= 0.75);
    otherwise
      error('lenia_kernel: unknown kernel core %s', shape);
  end
  heights = zeros(size(r));
  inside = r < 1;
  heights(inside) = peaks(index(inside) + 1);
  k = heights .* core;
end
