# Spec Delta

## ADDED Requirements

### Requirement: Auto-reveal the Material panel for the active material editor

The material editor SHALL ask the Exo shell to show the declared
`material-sidebar` panel through the SDK panel-request capability when a
material project opens and when its editor tab becomes active again. It SHALL
keep Exo's native panel controls authoritative, SHALL NOT auto-hide the panel
when focus leaves material editors, and SHALL degrade safely when panel
requests are unavailable.

#### Scenario: Open a material project

- **WHEN** the user opens a `*.material.json` material project in an Exo shell
  that supports panel requests
- **THEN** the material editor asks the shell to show the `material-sidebar`
  panel and the native Material panel becomes visible for that material editor

#### Scenario: Return to an open material editor tab

- **WHEN** an already-open material editor tab becomes the active tab again
  after the user switched to another tab or surface
- **THEN** the material editor asks the shell to show the `material-sidebar`
  panel again for that material editor

#### Scenario: Ignore other surfaces and editor instances

- **WHEN** an active-editor notification targets another plugin surface or a
  different material editor instance
- **THEN** the material editor does not ask the shell to show the panel on
  behalf of that notification

#### Scenario: Keep a manual hide until the next open or focus

- **WHEN** the user hides the Material panel through Exo's native panel controls
  while remaining in the same material editor
- **THEN** the editor does not immediately show the panel again, and the user
  can still show it through the native panel controls

#### Scenario: Re-show after a manual hide on later activation

- **WHEN** the user manually hides the Material panel and later opens another
  material project or switches away and back to a material editor tab
- **THEN** the material editor asks the shell to show the `material-sidebar`
  panel again for the newly active material editor

#### Scenario: Shell lacks panel request support

- **WHEN** the Exo shell reports that panel requests are unavailable
- **THEN** the editor skips automatic reveal without an error or blocking the
  graph editor, and the Material panel remains usable through native panel
  controls

#### Scenario: Panel show request fails

- **WHEN** the shell advertises panel request support but the show request is
  rejected or fails
- **THEN** the editor remains usable and displays an actionable, non-blocking
  message that the Material panel could not be opened automatically and can be
  opened from Exo's panel controls

#### Scenario: Do not auto-hide on focus loss

- **WHEN** focus leaves a material editor for another surface or tab
- **THEN** the material editor does not ask the shell to hide the
  `material-sidebar` panel, leaving hiding to Exo's native panel controls
