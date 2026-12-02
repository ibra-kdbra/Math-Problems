function [row, names, state] = lenia_stats(world, growth, step, time, state)
% LENIA_STATS  The statistics of a world, as one row, with the motion measured against the previous call.
%
%   [row, names, state] = lenia_stats(world, growth, step, time, state)
%
%   world   the cell values (the world wraps round)
%   growth  G(U) of the last step (same size as world)
%   state   the third output of the previous call (use [] for the first)
%
% The definitions are the ones of the Python package and the browser page (python/lenia/analysis.py):
% mass, mass change rate, peak, area (cells above 0.1), mass density, growth area and density
% (cells with positive growth), centre of mass (a circular mean, the world is a torus), speed,
% heading (degrees, 0 towards +column, 90 towards -row), turning rate, rotation rate (the strongest
% 2..6-fold part of the shape), radius of gyration, mass asymmetry about the heading axis,
% skewness along the heading and kurtosis of the distance from the centre.
  names = {'step', 'time', 'mass', 'growth', 'peak', 'area', 'density', 'growth_area', 'growth_density', ...
           'row', 'col', 'speed', 'heading', 'angular_speed', 'rotation', 'gyration', 'asymmetry', ...
           'skewness', 'kurtosis'};
  [H, W] = size(world);
  mass = sum(world(:));
  [row0, col0] = centre_of_mass(world);
  area = sum(world(:) > 0.1);
  positive = growth > 0;
  growth_area = sum(positive(:));
  growth_density = 0;
  if growth_area > 0
    growth_density = mean(growth(positive));
  end
  rate = 0; speed = 0; heading = 0; angular = 0; rotation = 0; moving = false;
  if ~isempty(state) && time > state.time
    elapsed = time - state.time;
    rate = (mass - state.mass) / elapsed;
    dy = wrap_delta(row0 - state.row, H);
    dx = wrap_delta(col0 - state.col, W);
    speed = hypot(dx, dy) / elapsed;
    heading = mod(atan2d(-dy, dx), 360);
    moving = speed > 1e-3;
    if moving && state.speed > 1e-3
      angular = wrap_delta(heading - state.heading, 360) / elapsed;
    end
  end
  % Distribution about the centre of mass.
  gyration = 0; asymmetry = 0; skewness = 0; kurtosis = 0;
  moments = zeros(1, 5);
  if mass > 0
    y = wrap_delta((1:H).' - 1 - row0, H) * ones(1, W);
    x = ones(H, 1) * wrap_delta((1:W) - 1 - col0, W);
    r2 = x .^ 2 + y .^ 2;
    gyration = sqrt(sum(sum(world .* r2)) / mass);
    if gyration > 0
      kurtosis = sum(sum(world .* r2 .^ 2)) / mass / gyration ^ 4;
    end
    if moving
      h = heading * pi / 180;
      along = x * cos(h) - y * sin(h);
      across = -x * sin(h) - y * cos(h);
      asymmetry = (sum(world(across > 0)) - sum(world(across < 0))) / mass;
      spread = sqrt(sum(sum(world .* along .^ 2)) / mass);
      if spread > 1e-9
        skewness = sum(sum(world .* along .^ 3)) / mass / spread ^ 3;
      end
    end
    z = x - 1i * y;
    radius = abs(z);
    unit = zeros(size(z));
    unit(radius > 0) = z(radius > 0) ./ radius(radius > 0);
    for k = 1:5
      moments(k) = sum(sum(world .* radius .* unit .^ (k + 1))) / mass;
    end
    if ~isempty(state) && time > state.time && any(state.moments ~= 0)
      [~, best] = max(abs(state.moments));
      if abs(state.moments(best)) > 1e-9
        turn = angle(moments(best) * conj(state.moments(best))) / (best + 1);
        rotation = turn * 180 / pi / (time - state.time);
      end
    end
  end
  row = [step, time, mass, rate, max(world(:)), area, 0, growth_area, growth_density, row0, col0, speed, ...
         heading, angular, rotation, gyration, asymmetry, skewness, kurtosis];
  if area > 0
    row(7) = mass / area;
  end
  state = struct('time', time, 'mass', mass, 'row', row0, 'col', col0, 'speed', speed, ...
                 'heading', heading, 'moments', moments);
end

function [row, col] = centre_of_mass(world)
  % Circular means (the world wraps round), as 0-based coordinates.
  [H, W] = size(world);
  row = circular_mean(sum(world, 2).', H);
  col = circular_mean(sum(world, 1), W);
end

function m = circular_mean(weights, period)
  z = sum(weights .* exp(1i * 2 * pi * (0:period - 1) / period));
  if abs(z) < 1e-12
    m = period / 2;
  else
    m = mod(angle(z), 2 * pi) * period / (2 * pi);
  end
end

function d = wrap_delta(d, period)
  d = mod(d + period / 2, period) - period / 2;
end
