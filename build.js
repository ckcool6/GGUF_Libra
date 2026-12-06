/**
 * Copyright 2026 Lu ZhiYuan
 * SPDX-License-Identifier: AGPL-3.0-only
 */

const { execSync } = require('child_process');
const path = require('path');
const fs = require('fs');

// ANSI Color definitions
const c = {
    reset: '\x1b[0m',
    bold: '\x1b[1m',
    red: '\x1b[31m',
    green: '\x1b[32m',
    cyan: '\x1b[36m',
    blue: '\x1b[34m',
};

// Formatted colored status tags
const TAG = {
    step: `${c.bold}${c.cyan}[STEP]${c.reset}`,
    ok: `${c.bold}${c.green}[OK]${c.reset}`,
    fail: `${c.bold}${c.red}[FAIL]${c.reset}`,
    info: `${c.bold}${c.blue}[INFO]${c.reset}`,
};

function getBuildMeta() {
    let version = 'dev';
    try {
        version = execSync('git describe --tags', {
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'ignore']
        }).trim();
    } catch (e) {
    }

    let gitCommit = 'none';
    try {
        gitCommit = execSync('git rev-parse --short HEAD', {
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'ignore']
        }).trim();
    } catch (e) { }

    const buildTime = new Date().toISOString();
    return { version, gitCommit, buildTime };
}

// Configuration
const RELEASE_DIR = path.join(__dirname, 'release');
const EXE_NAME = process.platform === 'win32' ? 'gguf-libra.exe' : 'gguf-libra';

// Command execution wrapper
function run(command, cwd = process.cwd()) {
    const cwdDisplay = cwd !== process.cwd() ? ` (cwd: ${cwd})` : '';
    console.log(`\n${TAG.step} Executing: ${command}${cwdDisplay}`);
    try {
        execSync(command, { stdio: 'inherit', cwd, shell: true });
        console.log(`${TAG.ok} Done`);
    } catch (error) {
        console.error(`\n${TAG.fail} Command failed: ${command}`);
        process.exit(1);
    }
}

// Safe file copy helper
function copyIfExists(srcFile, destDir) {
    const src = path.join(__dirname, srcFile);
    if (fs.existsSync(src)) {
        fs.copyFileSync(src, path.join(destDir, srcFile));
        console.log(`${TAG.info} Copied file: ${srcFile}`);
    }
}

console.log(`${c.bold}================ Starting Build Pipeline ================${c.reset}`);

// 0. Clean and prepare release directory
if (fs.existsSync(RELEASE_DIR)) {
    fs.rmSync(RELEASE_DIR, { recursive: true, force: true });
}
fs.mkdirSync(RELEASE_DIR, { recursive: true });

// 1. Build frontend distribution
run('npm install');
run('npm run build');

// 2. Compile Go binary into release directory
const outBinaryPath = path.join(RELEASE_DIR, EXE_NAME);
const { version, gitCommit, buildTime } = getBuildMeta();
console.log(`\n${TAG.info} Build Meta -> Version: ${version}, Commit: ${gitCommit}, Time: ${buildTime}`);

if (process.platform === 'win32') {
    const verMatch = version.match(/(\d+)\.(\d+)\.(\d+)/);
    const fileVersion = verMatch ? `${verMatch[1]}.${verMatch[2]}.${verMatch[3]}.0` : '0.0.0.0';

    let winresCmd = 'go-winres';
    try {
        execSync('where go-winres', { stdio: 'ignore' });
    } catch (e) {
        console.log(`${TAG.info} go-winres not found in PATH, falling back to "go run"...`);
        winresCmd = 'go run github.com/tc-hib/go-winres@v0.3.3';
    }

    const winresArgs =
        `simply --icon icon.png ` +
        `--file-version "${fileVersion}" ` +
        `--product-version "${version}" ` +
        `--product-name "gguf-libra" ` +
        `--file-description "gguf-libra" ` +
        `--original-filename "gguf-libra.exe" ` +
        `--copyright "Copyright 2026 Lu ZhiYuan"`;

    try {
        console.log(`\n${TAG.step} Generating Windows resources (.syso)...`);
        execSync(`${winresCmd} ${winresArgs}`, { stdio: 'inherit', shell: true });
        console.log(`${TAG.ok} Windows resources generated`);
    } catch (e) {
        console.log(`${TAG.info} Skipped Windows resources (go-winres unavailable or offline).`);
    }
}

const ldflags = `-X main.Version=${version} -X main.GitCommit=${gitCommit} -X main.BuildTime=${buildTime}`;
run('go mod download');
run(`go build -x -ldflags "${ldflags}" -o "${outBinaryPath}"`);

// 3. Archive frontend distribution and configurations
console.log(`\n${TAG.info} Archiving base runtime assets...`);
fs.cpSync(path.join(__dirname, 'dist'), path.join(RELEASE_DIR, 'dist'), { recursive: true });
console.log(`${TAG.info} Copied directory: dist/`);

copyIfExists('system_prompt.yaml', RELEASE_DIR);
copyIfExists('chain_history.json', RELEASE_DIR);

// Create empty data.bin 
const dataBinPath = path.join(RELEASE_DIR, 'data.bin');
fs.writeFileSync(dataBinPath, Buffer.alloc(0));
console.log(`${TAG.ok} Created empty data.bin placeholder in release directory`);

// 4. Compile Python parser into directory mode
console.log(`\n${TAG.info} Compiling Python parser to standalone directory...`);
const parserPyDir = path.join(__dirname, 'parser_py');
const targetParserPy = path.join(RELEASE_DIR, 'parser_py');

run('uv sync', parserPyDir);

// Output directly to RELEASE_DIR; PyInstaller will generate release/parser/
run(
    `uv run pyinstaller --onedir --console --clean --icon=NONE --distpath "${RELEASE_DIR}" --name parser main.py`,
    parserPyDir
);

// Rename generated release/parser directory to release/parser_py
fs.renameSync(path.join(RELEASE_DIR, 'parser'), targetParserPy);

console.log(`${TAG.ok} Python parser ready at: ${targetParserPy}`);

console.log(`\n${c.bold}================ Build Completed Successfully ================${c.reset}`);
console.log(`
Release package structure:
release/
├── ${EXE_NAME}
├── data.bin               (empty placeholder)
├── system_prompt.yaml
├── chain_history.json
├── dist/                  (bundled frontend assets)
└── parser_py/             (Python parser standalone runtime)
`);