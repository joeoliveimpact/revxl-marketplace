# Precedence

Approved, active notes win over any other copy of a rule. The generated rule files are the only rule source an agent reads. A rule that is not in them is not in force.

The markdown rules output writes this text at the top of the rules file it generates. `core/rules.mjs` holds the same words (`precedenceText()`), and a test keeps the two equal.
