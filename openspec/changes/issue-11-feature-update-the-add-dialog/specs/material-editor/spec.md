# Spec Delta

## ADDED Requirements

### Requirement: Add nodes from category menus

The graph editor toolbar SHALL present one add menu button per node category with readable category labels and SHALL open a selection of that category's node labels when activated; selecting a node SHALL add it with default parameters and automatic placement as a normal graph edit.

#### Scenario: Show one button per category instead of a single dropdown

- **WHEN** the graph editor renders its toolbar
- **THEN** the previous node-type select and separate **Add node** button are absent, and category buttons for Generator, Input, Filter, Blend, Ramp, Math, Channel, and Output are available

#### Scenario: Open a category to see only its nodes

- **WHEN** the user activates the **Input** category button
- **THEN** the open menu lists Image Input and Material Input and does not list nodes from other categories

#### Scenario: Select a node to add it

- **WHEN** the user opens the **Generator** category and selects **Noise**
- **THEN** a Noise node is added with its default parameters and automatic placement, the project is marked dirty as a normal graph edit, and the saved project remains schema v1

### Requirement: Keep category menus single-open and dismissible

At most one category menu SHALL be open at a time, and the graph editor SHALL close the open menu when a node is selected, its category button is activated again, Escape is pressed, or the user clicks outside the menu; pressing Escape SHALL return focus to the triggering category button.

#### Scenario: Opening another category replaces the open menu

- **WHEN** the Generator menu is open and the user activates the Input category button
- **THEN** the Generator menu closes and only the Input menu is open

#### Scenario: Selecting a node closes its menu

- **WHEN** the user selects a node from an open category menu
- **THEN** the node is added and the menu closes

#### Scenario: Toggle the open category closed

- **WHEN** a category menu is open and the user activates the same category button again
- **THEN** the menu closes without adding a node

#### Scenario: Dismiss with Escape and restore focus

- **WHEN** a category menu is open and the user presses Escape
- **THEN** the menu closes and focus returns to the category button that opened it

#### Scenario: Dismiss by clicking outside

- **WHEN** a category menu is open and the user clicks outside that menu and its category button
- **THEN** the menu closes

### Requirement: Keep category add controls accessible and themed

Category buttons and node menu items SHALL be keyboard-operable buttons with accessible names matching their visible labels, each category button SHALL expose whether its menu is expanded, and the new controls SHALL use the existing `--exo-*` theme styling.

#### Scenario: Operate the category menu from the keyboard

- **WHEN** the user focuses the Generator category button, activates it with Enter or Space, moves focus to the Noise menu item, and activates it with Enter or Space
- **THEN** the Generator menu opens, Noise is added, and the menu closes

#### Scenario: Expose expanded state and accessible names

- **WHEN** the Input category menu is closed and then opened
- **THEN** the button's accessible name is **Input**, its expanded state changes from collapsed to expanded, and the menu items expose their visible node labels such as **Material Input**

#### Scenario: Style controls with shell theme tokens

- **WHEN** the Exo shell switches between dark, light, and high-contrast themes
- **THEN** the category buttons and open menu follow the shell theme using existing `--exo-*` tokens

### Requirement: Preserve toolbar connection controls

Replacing the add-node control SHALL leave the graph editor's pending connection hint and **Cancel connection** action available alongside the category menu buttons.

#### Scenario: Connection controls remain available

- **WHEN** the user selects an output port to start a connection
- **THEN** the pending connection hint and **Cancel connection** button appear in the toolbar alongside the category buttons, and activating **Cancel connection** clears the pending connection without changing the graph
