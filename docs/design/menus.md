# Menus and choices

Cooper, December 25, 2026: dropdowns are compact and mostly plain, "but they can still be laid out nicely or
be pretty when it makes sense". This page says when a menu is the right control and what goes in it. How the
one shared menu is drawn is in [system](system.md#expo-menus-and-arrowheads).

## Six questions, first yes wins

| Question | Use |
| --- | --- |
| Is there only one thing to do? | A button with that action's own icon. A menu with one row is a wasted tap. |
| Is it on or off? | A switch. |
| Are there always two short choices? | Both, side by side in the row: `EnumChoice` with `pair`. |
| Is it a view people flip between all day? | Tabs on the page. A menu would hide where you can go. |
| Can the list grow, or does it need a search? | A sheet with search, such as `SearchableChoice`. |
| Is it a short list of values, actions or places? | A dropdown. |

Two choices with long names, such as "Just this one" and "This and later ones", stay a dropdown.

## What goes in a dropdown

- **Names are one to three words.** A row never repeats what it was opened from: "Pin", not "Pin Groceries".
  The control's own label says which record it is about.
- **Icons are on every row of a group, or on none.**
- **What cannot be taken back is last**, after a line, in the destructive color.
- **Color belongs to the thing.** A workspace or a calendar shows the tile it has everywhere else (`tile`).
  An action is never given a color to make a menu livelier.
- **The most used actions can be buttons.** Give two to four actions a one-word name (`short` on `RowAction`).
  A menu of four or more actions shows them side by side at the top, with the rest as rows. A shorter menu
  stays a list.
- **A short gray note says what a choice means here** (`detail`): "Every week" is "Fridays", and Mail is
  "Dana needs a reply". Leave it out when it would repeat the name.
- **One soft highlight.** The current value or place stands on a rounded tint. A value also has a check, so
  color is never the only sign.

## The workspace menu

The workspace's name opens it, on the phone and in a narrow browser window. Each workspace has its color tile
and one line about how it is doing. Memory, Agents and Settings are three buttons under them. On the phone,
holding the name shows the same menu to slide over. There is no page for switching workspaces.
