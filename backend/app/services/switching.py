# SPDX-License-Identifier: GPL-3.0-only
"""Which profile is in use. Pure rules, no input or files. What the user chose stays; only what the app changed by itself
is changed back:

  - after a boot the default profile is the base profile; a choice made with no game on screen becomes the base profile
  - a game with an assigned profile (the switch "use this profile in this game") uses that one, and no other can be chosen,
    except on the app's screen, where what is shown is what is in use: the choice becomes the game's assigned profile
  - turning the switch off removes the assignment and keeps the profile until another is chosen
  - when a game ends, the profile it was using stays (it becomes the base profile) ...
  - ... except when the game's assigned profile was selected by itself at its start, replacing another one, the switch is
    still on and nothing was chosen since: then the profile from before the game is used again
"""
from __future__ import annotations

from dataclasses import asdict, dataclass, field


class Locked(Exception):
    """The game on screen has an assigned profile."""


@dataclass
class Game:
    """What is remembered of a game while it runs."""

    replaced: bool = False          # its assigned profile took another one's place by itself when it started
    chosen: str | None = None       # the profile in use without the switch: chosen, or left when the switch was turned off


@dataclass
class Switching:
    base: str
    game: str | None = None                                  # the app id of the game on screen
    games: dict[str, Game] = field(default_factory=dict)     # the games that run

    def active(self, assignments: dict[str, str]) -> str:
        if self.game is None:
            return self.base
        known = self.games.get(self.game)
        return assignments.get(self.game) or (known.chosen if known else None) or self.base

    def locked(self, assignments: dict[str, str]) -> bool:
        return self.game is not None and self.game in assignments

    def choose(self, profile_id: str, assignments: dict[str, str], reassign: bool = False) -> None:
        """With `reassign` the choice made in a game with an assigned profile becomes its assigned one (changes
        `assignments` in place)."""
        if self.locked(assignments):
            if not reassign:
                raise Locked("the game uses its assigned profile")
            assignments[self.game] = profile_id
        if self.game is None:
            self.base = profile_id
        else:
            known = self.games.setdefault(self.game, Game())
            known.chosen, known.replaced = profile_id, False

    def set_game(self, game: str | None, running: list[str], assignments: dict[str, str]) -> None:
        """`game` is on screen; `running` are all games that run."""
        alive = set(running) | ({game} if game else set())
        for app in [app for app in self.games if app not in alive]:      # these ended
            known = self.games.pop(app)
            used = assignments.get(app) or known.chosen
            if used and not (app in assignments and known.replaced):
                self.base = used
        for app in sorted(alive - set(self.games)):                      # these started
            self.games[app] = Game(replaced=app in assignments and assignments[app] != self.base)
        self.game = game

    def set_switch(self, enabled: bool, assignments: dict[str, str]) -> None:
        """Changes `assignments` in place."""
        if self.game is None:
            raise Locked("no game is running")
        if enabled:
            assignments[self.game] = self.active(assignments)
        elif self.game in assignments:
            self.games.setdefault(self.game, Game()).chosen = assignments.pop(self.game)

    def forget(self, profile_id: str, fallback: str) -> None:
        """A profile was deleted."""
        if self.base == profile_id:
            self.base = fallback
        for known in self.games.values():
            if known.chosen == profile_id:
                known.chosen = None

    def to_dict(self) -> dict:
        return asdict(self)
