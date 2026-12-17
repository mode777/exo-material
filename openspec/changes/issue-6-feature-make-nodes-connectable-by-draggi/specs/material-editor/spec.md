# Spec Delta

## ADDED Requirements

### Requirement: Connect ports by dragging

The material editor SHALL let users create a connection by dragging from a port to an opposite-direction port in both directions: output to input and input to output.

#### Scenario: Drag from an output to an input

- **WHEN** the user presses a mouse button on an output port, drags to a compatible input port on another node, and releases
- **THEN** a connection is added with the dragged output as its source and the target input as its destination, the project is marked dirty through the normal graph edit path, and the pending wire disappears

#### Scenario: Drag from an input to an output

- **WHEN** the user presses a mouse button on an input port, drags to a compatible output port on another node, and releases
- **THEN** a connection is added with the target output as its source and the dragged input as its destination, the project is marked dirty through the normal graph edit path, and the pending wire disappears

#### Scenario: Releasing on empty canvas cancels the drag

- **WHEN** the user drags from a port and releases the mouse button without being over an opposite-direction port
- **THEN** no connection is added, the pending wire disappears, and the project content and dirty state remain unchanged

### Requirement: Show a pending wire during a port drag

While the user drags from a port, the material editor SHALL display a pending wire anchored at the dragged port whose free end follows the pointer and snaps to a hovered opposite-direction port.

#### Scenario: Pending wire follows the pointer

- **WHEN** the user moves the pointer after starting a drag from a port
- **THEN** the pending wire is rendered from the dragged port to the current pointer position in graph canvas coordinates, including when the canvas is scrolled

#### Scenario: Pending wire snaps to a hovered port

- **WHEN** the pointer moves over an opposite-direction port during a drag
- **THEN** the pending wire endpoint snaps to that port's connection point

#### Scenario: Escape cancels the pending wire

- **WHEN** a port drag is active and the user presses Escape
- **THEN** the pending wire disappears and the drag ends without adding a connection or changing the project

### Requirement: Indicate incompatible drop targets

While a port drag is active, the material editor SHALL evaluate the hovered opposite-direction port with the existing connection validation and SHALL show a forbidden state with a visible blocked icon and a not-allowed cursor when the port cannot accept the connection.

#### Scenario: Incompatible port kind shows forbidden state

- **WHEN** the user drags from a port over a port whose data kind is incompatible, including a Map Output node whose configured map expects a different kind
- **THEN** the hovered target and pending wire show the forbidden indicator and not-allowed cursor, and releasing does not create a connection or change the project

#### Scenario: Duplicate or cyclic connection shows forbidden state

- **WHEN** the user drags from a port over a target that would duplicate an existing connection or create a cycle
- **THEN** the hovered target shows the forbidden indicator, and releasing does not create a connection or change the project

#### Scenario: Same-direction port shows forbidden state

- **WHEN** the user drags from an output port over another output port, or from an input port over another input port
- **THEN** the hovered port shows the forbidden indicator, and releasing does not create a connection or change the project

#### Scenario: Rejected drop reports the validation error

- **WHEN** the user releases a port drag on a forbidden opposite-direction port
- **THEN** the material editor shows the existing connection validation message in the graph alert area and leaves the project content unchanged

### Requirement: Select and highlight connections

The material editor SHALL let users select an existing wire by clicking it, SHALL visibly highlight the selected wire without making it look like a selected node, and SHALL clear wire selection when the canvas background is clicked or the selected connection no longer exists.

#### Scenario: Click a wire to select it

- **WHEN** the user clicks an existing wire in the graph canvas
- **THEN** that wire becomes selected and is visually highlighted as a wire, distinct from node selection styling

#### Scenario: Click another wire to change selection

- **WHEN** a wire is selected and the user clicks a different wire
- **THEN** the newly clicked wire becomes the only selected wire and receives the highlight

#### Scenario: Click the canvas background to clear selection

- **WHEN** a wire is selected and the user clicks the empty graph canvas background
- **THEN** the wire selection is cleared and no wire is highlighted

#### Scenario: Clear selection when the connection disappears

- **WHEN** the selected connection is removed through the sidebar Remove button, by deleting one of its nodes, or by an external project reload
- **THEN** the stale wire selection is cleared

### Requirement: Delete the selected connection

When a connection is selected, the material editor SHALL delete it with Delete or Backspace and expose a toolbar remove control; destructive key presses SHALL be ignored while focus is in an editable control.

#### Scenario: Delete the selected wire with Delete or Backspace

- **WHEN** a wire is selected and the user presses Delete or Backspace while focus is not in an editable input, select, textarea, or content-editable element
- **THEN** the selected connection is removed from the project through the normal graph edit path, the project is marked dirty, and the wire selection is cleared

#### Scenario: Remove the selected wire from the toolbar

- **WHEN** a wire is selected and the user activates the toolbar remove control for the selected connection
- **THEN** the selected connection is removed from the project, the project is marked dirty, and the wire selection is cleared

#### Scenario: Do not delete while editing a node parameter

- **WHEN** a wire is selected and focus is inside a node parameter input, select, textarea, or content-editable element, and the user presses Backspace or Delete
- **THEN** the connection remains in the project and the project content is unchanged

#### Scenario: Key presses with no selected wire do nothing

- **WHEN** no wire is selected and the user presses Delete or Backspace outside an editable control
- **THEN** no connection or other project content changes

### Requirement: Preserve click-to-connect and sidebar removal

The material editor SHALL keep the existing click-to-connect port workflow and the existing Connections sidebar remove buttons available unchanged alongside drag-to-connect and canvas wire deletion.

#### Scenario: Click-to-connect still creates a connection

- **WHEN** the user clicks an output port and then a compatible input port, as before
- **THEN** the connection is created using the existing click-to-connect workflow and validation messages

#### Scenario: Sidebar remove still deletes a connection

- **WHEN** the user activates the Remove button for a connection in the Connections sidebar
- **THEN** that connection is removed from the project as before, without any manifest, schema, or sidebar behavior change
