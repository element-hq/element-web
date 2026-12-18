# Choosing an issue to work on

So you want to contribute to Element Web? That is awesome!

If you're not sure where to start, make sure you read
[CONTRIBUTING.md](../CONTRIBUTING.md), and the
[Development](../developer_guide.md#development) and
[Setting up a dev environment](../developer_guide.md#setting-up-a-dev-environment)
sections of the developer guide.

Maybe you've got something specific you'd like to work on? If it is a bug, make
sure there is an issue for it here and
[discuss it with the developers](https://matrix.to/#/#element-dev:matrix.org)
before you put a lot of time into it. If it is a feature or a change to how
Element works, file a
[feature request in element-meta](https://github.com/element-hq/element-meta/issues/new?template=enhancement.yml)
and wait for an answer first: see
[Feature requests](https://github.com/element-hq/element-meta/blob/develop/docs/process/feature-requests.md).

If you're looking for inspiration on where to start, keep reading!

## Finding a good first issue

Bugs and engineering tasks for Element Web live in the
[element-web](https://github.com/element-hq/element-web) repository, including
issues that actually need fixing in one of the related repos. Feature requests
live in [element-meta](https://github.com/element-hq/element-meta/issues).

The first place to look is for
[issues tagged with "good first issue"](https://github.com/element-hq/element-web/issues?q=is%3Aopen+is%3Aissue+label%3A%22good+first+issue%22).

Look through that list and find something that catches your interest. If there
is nothing, there, try gently asking in
[#element-dev:matrix.org](https://matrix.to/#/#element-dev:matrix.org) for
someone to add something.

When you're looking through the list, here are some things that might make an
issue a **GOOD** choice:

- It is a problem or feature you care about.
- It concerns a type of code you know a little about.
- You think you can understand what's needed.
- For a feature, it is accepted: the element-meta issue has the
  `X-Accepting-PRs` or `X-Accepting-PoC-PRs` label
  ([list](https://github.com/element-hq/element-meta/issues?q=is%3Aissue%20is%3Aopen%20label%3AX-Accepting-PRs%2CX-Accepting-PoC-PRs)).

Here are some things that might make it a **BAD** choice:

- You don't understand it (maybe add a comment asking a clarifying question).
- It sounds difficult, or is part of a larger change you don't know about.
- **It is tagged with `X-Needs-Design` or `X-Needs-Product`.**

**Element Web's Design and Product teams tend to be very busy**, so if you make
changes that require approval from one of those teams, you will probably have
to wait a very long time. The kind of change affected by this is changing the
way the product works, or how it looks in a specific area.

## Finding a good second issue

Once you've fixed a few small things, you can consider taking on something a
little larger. This should mostly be driven by what you find interesting, but
you may also find the
[Help Wanted](https://github.com/element-hq/element-web/issues?q=is%3Aissue+is%3Aopen+sort%3Aupdated-desc+label%3A%22Help+Wanted%22)
label useful.

Note that the same comment applies as in the previous section: if you want to
work in areas that require Design or Product approval, look for feature requests
in element-meta that are already accepting PRs rather than starting from an
idea of your own.

So you should **always avoid issues tagged with `X-Needs-Design` or
`X-Needs-Product`**.

## Asking questions

Feel free to ask questions about the issues or how to choose them in the
[#element-dev:matrix.org](https://matrix.to/#/#element-dev:matrix.org) Matrix
room.

## Thank you

Thank you again for contributing to Element Web. We welcome your contributions
and are grateful for your work. We find working on it great fun, and we hope
you do too!
