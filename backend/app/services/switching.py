# SPDX-License-Identifier: GPL-3.0-only
"""Which profile is in use. Pure rules, no input or files:

  - after a boot the default profile is the base profile; a choice made with no game on screen becomes the base profile
  - a game with an assigned profile (the switch "use this profile in this game") uses that one, and no other can be chosen
  - turning the switch off removes the assignment and keeps the profile until another is chosen
  - a choice made inside a game without the switch holds until that game ends
  - when the game on screen ends, the base profile is used again
"""
from __future__ import annotations

from dataclasses import asdict, dataclass, field


class Locked(Exception):
    """The game on screen has an assigned profile."""


@dataclass
class Switching:
    base: str
    game: str | None = None                                  # the app id of the game on screen
    manual: dict[str, str] = field(default_factory=dict)     # choices made inside games, until they end

    def active(self, assignments: dict[str, str]) -> str:
        if self.game is None:
            return self.base
        return assignments.get(self.game) or self.manual.get(self.game) or self.base

    def locked(self, assignments: dict[str, str]) -> bool:
        return self.game is not None and self.game in assignments

    def choose(self, profile_id: str, assignments: dict[str, str]) -> None:
        if self.locked(assignments):
            raise Locked("the game uses its assigned profile")
        if self.game is None:
            self.base = profile_id
        else:
            self.manual[self.game] = profile_id

    def set_game(self, game: str | None, running: list[str]) -> None:
        """`game` is on screen; `running` are all games that run (choices of games that ended are forgotten)."""
        self.game = game
        alive = set(running) | ({game} if game else set())
        self.manual = {app: chosen for app, chosen in self.manual.items() if app in alive}

    def set_switch(self, enabled: bool, assignments: dict[str, str]) -> None:
        """Changes `assignments` in place."""
        if self.game is None:
            raise Locked("no game is running")
        if enabled:
            assignments[self.game] = self.active(assignments)
        elif self.game in assignments:
            self.manual[self.game] = assignments.pop(self.game)

    def forget(self, profile_id: str, fallback: str) -> None:
        """A profile was deleted."""
        if self.base == profile_id:
            self.base = fallback
        self.manual = {app: chosen for app, chosen in self.manual.items() if chosen != profile_id}

    def to_dict(self) -> dict:
        return asdict(self)
