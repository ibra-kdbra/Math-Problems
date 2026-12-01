function g = lenia_growth(u, rule)
% LENIA_GROWTH  The growth map G(u) of a rule, +1 at u = mu and falling to -1 away from it.
  switch rule.growth
    case 'polynomial'
      g = 2 * max(0, 1 - (u - rule.mu) .^ 2 / (9 * rule.sigma ^ 2)) .^ 4 - 1;
    case 'gaussian'
      g = 2 * exp(-(u - rule.mu) .^ 2 / (2 * rule.sigma ^ 2)) - 1;
    case 'rectangle'
      g = 2 * (abs(u - rule.mu) <= rule.sigma) - 1;
    otherwise
      error('lenia_growth: unknown growth map %s', rule.growth);
  end
end
