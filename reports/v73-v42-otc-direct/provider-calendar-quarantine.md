# Native Yahoo calendar-conflict repair (final Sourcev75)

Observed in actual Sourcev74 Worker logs: Yahoo HTTP200 was followed by `YAHOO_CLOSED_SESSION_DATA_CONFLICT`, rejecting the entire year. MIS HTTP200 returned no verified trades during the pre-open reset. These are different failures; neither is evidence that the site has only67known OTC identities.

Yahoo history now quarantines official-closure-date rows and retains other validated same-symbol OHLCV rows. Excluded dates are carried in the response/history trace and native source logs. FinMind price and institutional normalization follows the same exclusion rule. Wrong symbols, invalid OHLCV, non-integer share units, duplicate dates and incomplete institutional categories remain rejected. No closed-day row or zero substitute enters indicators or institutional totals.

A25/26-era arbitrary failing row was not made valid: only explicit known official closure dates are excluded, and the accepted series retains its source/date basis. Adjusted prices are not fabricated.

Acceptance: Source259/259 related regressions;27/27 direct stock/provider/Canvas/universe tests, including separate Yahoo and FinMind institutional holiday-conflict tests; Production Build PASS;127 existing TypeScript diagnostics with0new;0new changed-file ESLint diagnostics. Locked remains v42 because this normalization is Source-only and the signed Reader contract is unchanged.

See accompanying raw logs. Formal individual-stock API results are not inferred from these synthetic-provider tests. Publication advances Source tov75 because saved versions are immutable. No SQL, migration, DB binding, Secret, membership/quota or Writer changes.
