# Hyperfy construction request

Using primarely polyfork
models, create lake side scene. make it very detailed.

Read manifest.json, authoring.md, and hyperfy-skill/SKILL.md before choosing which apps to change.
Follow the bundled Hyperfy skill and its relevant references/tools; use authoring.md for request-specific overrides.
Use manifest.intersections and apps/ as spatial context (1 intersected apps).
If this request refers to an intersected construction, edit that app in its original local frame.
Use the prompt-box as a region hint; align placement and openings to the actual construction.
For standalone objects, return one .hyp targeting each corresponding prompt-box instead.
Set blueprint.props.promptBoxRequestId to pXZzaWNqXn.
Set blueprint.props.promptBoxTargetEntityId to each modified instance's entityId.
For every edited asset, update BOTH its blueprint reference and assets[].url to the same final SHA-256 URL.
Rebuild each .hyp header and asset payload, then run authoring.md's required package checks on the final ZIP.
Return a modified .hyp, or result.zip containing unchanged manifest.json and only the changed .hyp apps.
