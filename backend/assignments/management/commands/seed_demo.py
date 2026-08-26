"""
Seed the database with demo ASSIGNMENTS only.

Usage (from the project root, with the venv active):

    python manage.py seed_demo

Idempotent — safe to run repeatedly. Creates three published CS
assignments across languages:

    cs-two-sum        Python       — hash-map warm-up
    cs-c-mario        C            — loops & nested iteration
    cs-js-parentheses JavaScript   — stacks & string handling

This command deliberately does NOT create user accounts.
Create accounts yourself:

    python manage.py createsuperuser          # your admin/professor login
    # then add students/professors in Django admin → Users → Add
"""

from __future__ import annotations

import json

from django.core.management.base import BaseCommand

from assignments.models import Assignment

CS_DESCRIPTION = """
<h2>Two Sum</h2>
<p>Given an array of integers <code>nums</code> and an integer <code>target</code>,
return the <em>indices</em> of the two numbers that add up to <code>target</code>.</p>
<ul>
  <li>Each input will have exactly one solution.</li>
  <li>You may not use the same element twice.</li>
  <li>Return the answer in any order.</li>
</ul>
<h3>Example</h3>
<pre><code>Input:  nums = [2,7,11,15], target = 9
Output: [0,1]</code></pre>
<h3>Hints available</h3>
<p>Ask the tutor about hash maps, complements, or loop invariants — it will
trace your logic and point you forward, never solve it for you.</p>
""".strip()

CS_STARTER = """def two_sum(nums: list[int], target: int) -> list[int]:
    # Your solution here
    pass
"""

C_TITLE = "Half-Pyramid (Mario)"

C_DESCRIPTION = """
<h2>Half-Pyramid</h2>
<p>Toward the end of World&nbsp;1-1 in Nintendo's Super Mario Bros., Mario must
ascend a right-aligned half-pyramid of blocks.</p>
<p>Write a program in C that prompts the user for a height <code>1–8</code>
(inclusive, re-prompting on invalid input via <code>scanf</code>), then prints
a right-aligned half-pyramid of that height.</p>
<h3>Example</h3>
<pre><code>Height: 4
   #
  ##
 ###
####</code></pre>
<h3>Hints available</h3>
<p>Ask the tutor about nested loops, padding with spaces, or why
<code>%i</code> needs an ampersand in <code>scanf</code> — it will trace your
logic line by line and show you where things go wrong, never write it for you.</p>
""".strip()

C_STARTER = """#include <stdio.h>

int main(void)
{
    int height;
    // TODO: prompt until 1 <= height <= 8 (scanf("%i", &height))

    // TODO: print the right-aligned half-pyramid

    return 0;
}
"""

JS_TITLE = "Valid Parentheses"

JS_DESCRIPTION = """
<h2>Valid Parentheses</h2>
<p>Given a string <code>s</code> containing just the characters
<code>'('</code>, <code>')'</code>, <code>'{'</code>, <code>'}'</code>,
<code>'['</code> and <code>']'</code>, determine if the input is valid:</p>
<ul>
  <li>Open brackets must be closed by the <em>same type</em> of bracket.</li>
  <li>Open brackets must be closed in the <em>correct order</em>.</li>
</ul>
<h3>Examples</h3>
<pre><code>Input: "()[]{}"  → true
Input: "(]"      → false
Input: "([)]"    → false</code></pre>
<h3>Hints available</h3>
<p>Stuck? Ask the tutor about LIFO structures, matching pairs, or what your
loop is doing on the string <code>"([)]"</code> specifically — it will walk
through your code with you step by step.</p>
""".strip()

JS_STARTER = """// Valid Parentheses
/**
 * @param {string} s
 * @return {boolean}
 */
function isValid(s) {
  // Your solution here
}
"""


class Command(BaseCommand):
    help = "Seed demo CS assignments (multiple languages). No accounts are created."

    def handle(self, *args, **options):
        # ── Assignments ────────────────────────────────────────────────────
        seeds = [
            dict(
                slug="cs-two-sum",
                title="Two Sum",
                subject_type="CS",
                description_html=CS_DESCRIPTION,
                starter_code=CS_STARTER,
                language="python",
            ),
            dict(
                slug="cs-c-mario",
                title=C_TITLE,
                subject_type="CS",
                description_html=C_DESCRIPTION,
                starter_code=C_STARTER,
                language="c",
            ),
            dict(
                slug="cs-js-parentheses",
                title=JS_TITLE,
                subject_type="CS",
                description_html=JS_DESCRIPTION,
                starter_code=JS_STARTER,
                language="javascript",
            ),
        ]

        created_list = []
        for seed in seeds:
            obj, created = Assignment.objects.update_or_create(
                slug=seed["slug"],
                defaults={
                    **seed,
                    "max_points": 100,
                    "is_published": True,
                },
            )
            created_list.append({"slug": obj.slug, "language": obj.language, "created": created})

        summary = {"assignments": created_list}
        self.stdout.write(self.style.SUCCESS(json.dumps(summary, indent=2)))
