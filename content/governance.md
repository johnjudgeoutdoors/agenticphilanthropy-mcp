# How these tools behave

The Agentic Philanthropy tools follow one rule: humans authorize, and agents execute within bounded mandates. Agents may never expand, renew or reinterpret their own authority.

In this release every tool is read-only and marked `readOnlyHint` for MCP clients:

- `define_term` returns glossary definitions with their attribution.
- `lookup_nonprofit` returns public IRS data.
- `check_eligibility` is a first screen for grant eligibility. It is not legal or tax advice, and every result points to the IRS Tax Exempt Organization Search for confirmation.
- `five_ts_snapshot` turns ratings the person gives into a short profile. It does not guess ratings.

No tool moves money, contacts anyone, or stores personal or donor information. Later tools that draft grant recommendations or record a Philanthropic Mandate will be marked so that clients pause for a person's approval before each call.
