# Spec Delta

## ADDED Requirements

### Requirement: Render the ready editor view without an in-page header

The ready material editor view SHALL render without an in-page application header, title, file path, or Saved/Unsaved changes status pill, leaving file identity and dirty state indication to the Exo shell tab.

#### Scenario: Render the ready editor without a header

- **WHEN** a material project session is ready and the editor displays the node graph
- **THEN** the ready editor view has no `<header>` application header, does not show the "Exo Material" heading, does not display the project file path, and does not show a "Saved" or "Unsaved changes" status pill

#### Scenario: Keep dirty tracking and shell reporting

- **WHEN** the user edits the graph and later saves successfully
- **THEN** the session still marks the project dirty and clean and reports that state through the existing Exo shell save and dirty mechanism, without displaying a status pill in the editor view

#### Scenario: Keep the project path available to export

- **WHEN** the user exports a valid open material project
- **THEN** the editor still supplies the project path used to derive the sibling export folder, even though the path is no longer displayed in a header

#### Scenario: Keep the boot and error view heading

- **WHEN** the editor mounts without a session or with a boot error
- **THEN** the boot/error view still shows the "Exo Material" heading and an alert with the error message, and no editable editor view is rendered
