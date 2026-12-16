# Spec Delta

## ADDED Requirements

### Requirement: Pick a Material Input folder from workspace metadata

The material editor SHALL provide a **Pick material…** action on a Material Input node that opens the Exo workspace file picker for a single `metadata.json` selection and, on success, stores the selected file's containing workspace folder in the node's existing `folder` parameter.

#### Scenario: Choose a workspace metadata file

- **WHEN** the user activates **Pick material…** on a Material Input node and selects `/PolyHaven/rock_face_03/metadata.json` in the workspace picker
- **THEN** the node's `folder` parameter is updated to `/PolyHaven/rock_face_03`, the project is marked dirty as a normal graph edit, and the saved project remains schema v1 with no new node or parameter schema

#### Scenario: Cancel the picker

- **WHEN** the user dismisses the workspace picker without selecting a file
- **THEN** the node's current `folder` value and the project content remain unchanged, and no new edit or dirty transition is recorded

#### Scenario: Keep the picker request single-file

- **WHEN** the user activates **Pick material…**
- **THEN** the picker is requested without multi-select, and a picker request already in flight is not duplicated

### Requirement: Validate a selected material before updating the node

When a file is selected from the workspace picker, the material editor SHALL require the file to be named `metadata.json` and SHALL read and validate its material metadata before replacing the node's `folder` parameter; any rejected selection SHALL leave the current folder unchanged and show an actionable error.

#### Scenario: Reject a non-metadata file

- **WHEN** the user selects a workspace file whose basename is not `metadata.json` (for example `/PolyHaven/rock_face_03/rock_face_03_diff_2k.jpg` or `/PolyHaven/rock_face_03/other.json`)
- **THEN** the material editor shows an actionable error naming the required `metadata.json` file, and the node's existing `folder` value and project content remain unchanged

#### Scenario: Reject unreadable metadata

- **WHEN** the user selects a `metadata.json` path that cannot be read from the workspace
- **THEN** the material editor shows an actionable error, and the node's existing `folder` value and project content remain unchanged

#### Scenario: Reject invalid material metadata

- **WHEN** the user selects a `metadata.json` file whose content is not valid JSON or has no usable `selection.maps` entries
- **THEN** the material editor shows the validation error, and the node's existing `folder` value and project content remain unchanged

### Requirement: Preserve manual folder entry and report picker failures

The Material Input node SHALL keep its **Material folder** text field available for manual entry alongside **Pick material…**, and any picker failure SHALL be reported to the user without preventing manual entry or changing the current folder.

#### Scenario: Enter a folder manually

- **WHEN** the user edits the **Material folder** text field directly
- **THEN** the typed folder value is stored in the node's `folder` parameter as before, independently of the picker

#### Scenario: Picker unavailable or denied

- **WHEN** the Exo shell does not support the workspace file picker, the plugin lacks picker permission, or the picker request fails with a shell error
- **THEN** the material editor shows an actionable error that manual folder entry remains available, and the node's current `folder` value and project content remain unchanged
