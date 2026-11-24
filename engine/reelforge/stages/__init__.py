"""Pipeline stages. Each stage is a pure-ish function over the typed contracts
in reelforge.schemas, so stages are independently testable and the pipeline is
resumable from the JSON sidecars they write."""
