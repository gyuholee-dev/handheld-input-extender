# SPDX-License-Identifier: GPL-3.0-only
"""The rows of the spec's switching table."""
import pytest

from app.services.switching import Locked, Switching


def test_choice_at_home_becomes_the_base():
    switching = Switching(base="passthrough")
    switching.choose("a", {})
    assert switching.base == "a" and switching.active({}) == "a"


def test_assigned_game_uses_its_profile_and_returns_afterwards():
    switching, assigned = Switching(base="a"), {"10": "b"}
    switching.set_game("10", ["10"], assigned)
    assert switching.active(assigned) == "b"
    with pytest.raises(Locked):
        switching.choose("c", assigned)
    switching.set_game(None, [], assigned)
    assert switching.base == "a" and switching.active(assigned) == "a"


def test_choice_inside_a_game_without_the_switch_stays_after_it():
    switching = Switching(base="a")
    switching.set_game("10", ["10"], {})
    switching.choose("b", {})
    switching.set_game(None, ["10"], {})        # home while the game still runs
    assert switching.base == "a"
    switching.set_game("10", ["10"], {})
    assert switching.active({}) == "b"
    switching.set_game(None, [], {})            # the game ended
    assert switching.base == "b" and switching.active({}) == "b"


def test_turning_the_switch_off_keeps_the_profile_after_the_game():
    switching, assigned = Switching(base="a"), {"10": "b"}
    switching.set_game("10", ["10"], assigned)
    switching.set_switch(False, assigned)
    assert assigned == {} and switching.active(assigned) == "b"
    switching.set_game(None, [], assigned)
    assert switching.base == "b"


def test_choosing_then_turning_the_switch_on_keeps_the_chosen_profile():
    switching, assigned = Switching(base="a"), {}
    switching.set_game("10", ["10"], assigned)
    switching.choose("b", assigned)
    switching.set_switch(True, assigned)
    assert assigned == {"10": "b"}
    switching.set_game(None, [], assigned)
    assert switching.base == "b" and assigned == {"10": "b"}


def test_off_and_on_again_without_a_choice_still_returns():
    switching, assigned = Switching(base="a"), {"10": "b"}
    switching.set_game("10", ["10"], assigned)
    switching.set_switch(False, assigned)
    switching.set_switch(True, assigned)
    switching.set_game(None, [], assigned)
    assert switching.base == "a"


def test_off_choose_and_on_again_keeps_the_choice():
    switching, assigned = Switching(base="a"), {"10": "b"}
    switching.set_game("10", ["10"], assigned)
    switching.set_switch(False, assigned)
    switching.choose("c", assigned)
    switching.set_switch(True, assigned)
    switching.set_game(None, [], assigned)
    assert switching.base == "c" and assigned == {"10": "c"}


def test_each_game_has_its_own_choice_while_both_run():
    switching = Switching(base="a")
    switching.set_game("10", ["10"], {})
    switching.choose("b", {})
    switching.set_game("20", ["10", "20"], {})
    assert switching.active({}) == "a"
    switching.set_game("20", ["20"], {})        # game 10 ended while another is on screen
    assert switching.base == "b" and switching.active({}) == "b"


def test_switch_needs_a_game_and_deleted_profiles_are_forgotten():
    switching = Switching(base="a")
    with pytest.raises(Locked):
        switching.set_switch(True, {})
    switching.set_game("10", ["10"], {})
    switching.choose("b", {})
    switching.forget("b", "passthrough")
    switching.forget("a", "passthrough")
    assert switching.active({}) == "passthrough"
