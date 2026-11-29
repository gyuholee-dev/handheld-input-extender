# SPDX-License-Identifier: GPL-3.0-only
"""The rows of the spec's switching table."""
import pytest

from app.services.switching import Locked, Switching


def test_choice_at_home_becomes_the_base():
    switching = Switching(base="passthrough")
    switching.choose("a", {})
    assert switching.base == "a" and switching.active({}) == "a"


def test_assigned_game_uses_its_profile_and_locks_the_choice():
    switching, assigned = Switching(base="a"), {"10": "b"}
    switching.set_game("10", ["10"])
    assert switching.active(assigned) == "b"
    with pytest.raises(Locked):
        switching.choose("c", assigned)
    switching.set_game(None, [])
    assert switching.active(assigned) == "a"


def test_switch_assigns_the_profile_in_use_and_keeps_it_when_turned_off():
    switching, assigned = Switching(base="a"), {}
    switching.set_game("10", ["10"])
    switching.choose("b", assigned)
    switching.set_switch(True, assigned)
    assert assigned == {"10": "b"}
    switching.set_switch(False, assigned)
    assert assigned == {} and switching.active(assigned) == "b"
    switching.choose("c", assigned)
    assert switching.active(assigned) == "c"


def test_choice_inside_a_game_ends_with_the_game():
    switching = Switching(base="a")
    switching.set_game("10", ["10"])
    switching.choose("b", {})
    switching.set_game("20", ["10", "20"])   # another game comes to the screen
    assert switching.active({}) == "a"
    switching.set_game("10", ["10", "20"])
    assert switching.active({}) == "b"
    switching.set_game(None, ["20"])         # game 10 ended
    switching.set_game("10", ["10", "20"])
    assert switching.active({}) == "a"


def test_switch_needs_a_game_and_deleted_profiles_are_forgotten():
    switching = Switching(base="a")
    with pytest.raises(Locked):
        switching.set_switch(True, {})
    switching.set_game("10", ["10"])
    switching.choose("b", {})
    switching.forget("b", "passthrough")
    switching.forget("a", "passthrough")
    assert switching.active({}) == "passthrough"
