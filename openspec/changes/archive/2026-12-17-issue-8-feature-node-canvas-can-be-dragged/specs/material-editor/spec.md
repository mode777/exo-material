# Spec Delta

## ADDED Requirements

### Requirement: Bounded node canvas viewport

The material editor SHALL render the node graph inside a bounded canvas viewport that fills the available graph panel area and pans and zooms graph content independently of the editor header, graph toolbar, and side panel.

#### Scenario: Canvas fills the available graph area

- **WHEN** the material editor displays a project graph
- **THEN** the node canvas occupies the available graph panel area with a bounded size that does not grow with the number or positions of nodes, and the header, graph toolbar, and side panel remain fixed outside the panned and zoomed content

#### Scenario: Pan and zoom do not scroll the editor chrome

- **WHEN** the user pans or zooms the node canvas
- **THEN** only the node cards and wires move or scale inside the canvas while the header, graph toolbar, and side panel stay in place

#### Scenario: Usable narrow layout

- **WHEN** the editor is rendered at a narrow width below the responsive breakpoint
- **THEN** the node canvas retains a bounded height and remains usable with its own pan and zoom instead of growing with graph content

### Requirement: Pan the node canvas

The material editor SHALL let users pan the node canvas by dragging with the Pan tool, dragging with the middle mouse button, or holding Space and dragging with the primary mouse button, and SHALL move node cards and wires together.

#### Scenario: Pan with the Pan tool

- **WHEN** the Pan tool is active and the user presses the primary mouse button on the canvas and drags
- **THEN** the node cards and wires move together by the drag distance, and the project content and dirty state remain unchanged

#### Scenario: Pan with the middle mouse button

- **WHEN** the user presses the middle mouse button on the canvas and drags while any tool is active
- **THEN** the node canvas pans without requiring the Pan tool and without changing node coordinates in the project

#### Scenario: Pan with Space held

- **WHEN** the canvas has focus and the user holds Space while pressing the primary mouse button and dragging
- **THEN** the node canvas pans instead of dragging a node or selecting canvas content

#### Scenario: Space does not intercept form editing

- **WHEN** keyboard focus is inside a text input, number input, select, or color input in the editor, or a button is being activated with Space
- **THEN** Space is not treated as a pan modifier and the form control or button receives the key normally

### Requirement: Zoom the node canvas

The material editor SHALL let users zoom the node canvas with the mouse wheel or explicit zoom toolbar controls within a bounded zoom range of 25% to 400%, scaling node cards and wires together.

#### Scenario: Mouse wheel zooms toward the pointer

- **WHEN** the user scrolls the mouse wheel over the node canvas
- **THEN** the canvas zoom changes within the 25% to 400% limits and the graph point beneath the pointer stays under the pointer

#### Scenario: Zoom toolbar controls

- **WHEN** the user activates the toolbar Zoom in or Zoom out control, or uses the active Zoom tool on the canvas
- **THEN** the canvas zoom steps in or out within the 25% to 400% limits while node cards and wires scale together

#### Scenario: Zoom limits are enforced

- **WHEN** the user continues zooming beyond 25% or 400%
- **THEN** the zoom stops at the corresponding limit without inverting or breaking the canvas transform

#### Scenario: Reset the view

- **WHEN** the user activates the toolbar Reset view control
- **THEN** the canvas zoom returns to 100% and the pan offset returns to the default origin without changing the project

### Requirement: Explicit canvas toolbar controls

The graph toolbar SHALL provide explicit, keyboard-accessible controls for the Pan tool, the Zoom tool, Zoom in, Zoom out, and Reset view, with visible active and disabled states.

#### Scenario: Active tool is exposed

- **WHEN** the user activates the Pan tool or Zoom tool
- **THEN** the active tool is indicated visually and exposed to assistive technology as a pressed toggle, and the other mode tool is not pressed

#### Scenario: Controls have accessible names

- **WHEN** the user navigates the graph toolbar with a keyboard or screen reader
- **THEN** each canvas control is a focusable button with a descriptive accessible name and its enabled or disabled state is announced

#### Scenario: Zoom controls respect limits

- **WHEN** the canvas zoom is at 400% or at 25%
- **THEN** the corresponding Zoom in or Zoom out control is disabled

### Requirement: Preserve editing and ephemeral viewport state

The pan and zoom transform SHALL be ephemeral UI state that does not alter the project schema, saved expanded coordinates, or dirty state, and graph editing SHALL remain accurate at every pan and zoom.

#### Scenario: Viewport changes do not modify the project

- **WHEN** the user pans, zooms, or resets the canvas view
- **THEN** the project content, saved node coordinates, serialization output, and dirty state remain unchanged

#### Scenario: Node dragging uses graph coordinates at any zoom

- **WHEN** the user drags a node header while the canvas is panned or zoomed and the Pan tool is not active
- **THEN** the node's stored coordinates change by the pointer delta converted to graph coordinates, the node follows the pointer, and the project is marked dirty as a normal edit

#### Scenario: Left-click editing remains available

- **WHEN** the Pan tool is not active and the user selects a node, activates a port, edits a node parameter, or activates Pick material at any pan or zoom level
- **THEN** those existing graph interactions continue to work and are positioned accurately on the transformed canvas

#### Scenario: Middle-button and Space gestures do not trigger node edits

- **WHEN** the user starts a pan with the middle mouse button or Space plus primary drag over a node
- **THEN** the canvas pans without selecting the node, moving node coordinates, or starting a connection
