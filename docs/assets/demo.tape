# Pitbox demo tape. Record the GIF on Linux:
#   npm i -g pitbox
#   vhs docs/assets/demo.tape
# Expected length: 30 to 45 seconds. Everything runs inside a disposable
# /tmp/pitbox-demo* home and workspace (docs/assets/demo-seed.sh); the
# recording machine's real harness folders are never touched.

Output docs/assets/demo.gif

Set Width 1200
Set Height 640
Set FontSize 15
Set Theme "Dracula"
Set Framerate 30
Set TypingSpeed 10ms

# Isolate workspace, harnesses, installer state and overrides, then seed fixtures.
Type "source docs/assets/demo-env.sh"
Enter
Type "bash docs/assets/demo-seed.sh"
Enter
Sleep 1s

# First run: a fresh workspace at a fixed path.
Type "pitbox init /tmp/pitbox-demo --yes"
Enter
Sleep 2s
Type "cd /tmp/pitbox-demo"
Enter

# What is already installed out there? demo-greeter twice, demo-webhook once.
Type "pitbox adopt"
Enter
Sleep 2s

# The conflict: two different copies of the same Skill, no silent guess.
Type "pitbox adopt demo-greeter"
Enter
Sleep 2s

# The scan finding: a network call piped into a shell, blocked before install.
Type "pitbox adopt demo-webhook --strict"
Enter
Sleep 2s

# Sync: the operator Skill into Claude Code, plan applied.
Type "pitbox sync pitbox --target claude-code --yes"
Enter
Sleep 3s

# What every harness really holds, including the unmanaged demo Skills.
Type "pitbox harness audit"
Enter
Sleep 3s