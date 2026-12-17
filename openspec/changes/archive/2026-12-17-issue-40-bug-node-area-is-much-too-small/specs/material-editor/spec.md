# Spec Delta

## MODIFIED Requirements

### Requirement: Bounded node canvas viewport

The material editor SHALL render the node graph inside a bounded canvas viewport that fills the available width and height of the editor frame after fixed editor chrome, and pans and zooms graph content independently of the editor header, graph toolbar, and side panel.

#### Scenario: Canvas fills the available graph area

- **WHEN** the material editor displays a project graph in the ready editor view
- **THEN** the node canvas occupies all remaining space in the editor frame below the graph toolbar, expanding in both width and height instead of collapsing to a small strip, while the header, graph toolbar, and side panel remain fixed outside the panned and zoomed content

#### Scenario: Canvas adapts to frame and window resizes

- **WHEN** the editor frame or window is resized while a project graph is displayed
- **THEN** the node canvas expands or shrinks with the available editor frame area in both width and height without being pinned to a fixed pixel height or capped by its parent's content height

#### Scenario: Canvas size stays bounded to the editor frame

- **WHEN** nodes are added, moved far apart, or positioned outside the visible area
- **THEN** the node canvas keeps the editor frame's available size and does not grow with the number or positions of nodes

#### Scenario: Pan and zoom do not scroll the editor chrome

- **WHEN** the user pans or zooms the node canvas
- **THEN** only the node cards and wires move or scale inside the canvas while the header, graph toolbar, and side panel stay in place

#### Scenario: Usable narrow layout

- **WHEN** the editor is rendered at a narrow width below the responsive breakpoint
- **THEN** the node canvas fills the available editor height rather than using a fixed short height, remains bounded to the editor frame instead of growing with graph content, and remains usable with its own pan and zoom
