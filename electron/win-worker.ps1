Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;

public class WinInput {
    [StructLayout(LayoutKind.Sequential)]
    public struct POINT {
        public int X;
        public int Y;
    }

    [DllImport("user32.dll")]
    public static extern bool GetCursorPos(out POINT lpPoint);

    [DllImport("user32.dll")]
    public static extern bool SetCursorPos(int X, int Y);

    [DllImport("user32.dll")]
    public static extern void mouse_event(uint dwFlags, int dx, int dy, uint dwData, UIntPtr dwExtraInfo);

    [DllImport("user32.dll")]
    public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);

    public const uint MOUSEEVENTF_LEFTDOWN = 0x0002;
    public const uint MOUSEEVENTF_LEFTUP = 0x0004;
    public const uint MOUSEEVENTF_RIGHTDOWN = 0x0008;
    public const uint MOUSEEVENTF_RIGHTUP = 0x0010;
    public const uint KEYEVENTF_KEYUP = 0x0002;

    public static void Click(string button, bool useCoords, int x, int y) {
        if (useCoords) {
            SetCursorPos(x, y);
        }
        if (button == "right") {
            mouse_event(MOUSEEVENTF_RIGHTDOWN, 0, 0, 0, UIntPtr.Zero);
            mouse_event(MOUSEEVENTF_RIGHTUP, 0, 0, 0, UIntPtr.Zero);
        } else if (button == "double") {
            mouse_event(MOUSEEVENTF_LEFTDOWN, 0, 0, 0, UIntPtr.Zero);
            mouse_event(MOUSEEVENTF_LEFTUP, 0, 0, 0, UIntPtr.Zero);
            System.Threading.Thread.Sleep(40);
            mouse_event(MOUSEEVENTF_LEFTDOWN, 0, 0, 0, UIntPtr.Zero);
            mouse_event(MOUSEEVENTF_LEFTUP, 0, 0, 0, UIntPtr.Zero);
        } else {
            mouse_event(MOUSEEVENTF_LEFTDOWN, 0, 0, 0, UIntPtr.Zero);
            mouse_event(MOUSEEVENTF_LEFTUP, 0, 0, 0, UIntPtr.Zero);
        }
    }

    public static void TapKey(byte vk) {
        keybd_event(vk, 0, 0, UIntPtr.Zero);
        System.Threading.Thread.Sleep(30);
        keybd_event(vk, 0, KEYEVENTF_KEYUP, UIntPtr.Zero);
    }

    public static void JiggleMouse() {
        POINT p;
        if (GetCursorPos(out p)) {
            SetCursorPos(p.X + 1, p.Y);
            System.Threading.Thread.Sleep(20);
            SetCursorPos(p.X, p.Y);
        }
    }
}
"@

[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Write-Output "READY"
[Console]::Out.Flush()

while ($true) {
    $line = [Console]::In.ReadLine()
    if ($null -eq $line) { break }
    $parts = $line.Split(" ")
    $cmd = $parts[0]

    switch ($cmd) {
        "CLICK" {
            # CLICK <left|right|double> <0|1 useCoords> <x> <y>
            $btn = $parts[1]
            $useCoords = ($parts[2] -eq "1")
            $x = [int]$parts[3]
            $y = [int]$parts[4]
            [WinInput]::Click($btn, $useCoords, $x, $y)
        }
        "POS" {
            $p = New-Object WinInput+POINT
            [WinInput]::GetCursorPos([ref]$p) | Out-Null
            Write-Output ("POS " + $p.X + " " + $p.Y)
            [Console]::Out.Flush()
        }
        "KEY" {
            $vk = [byte]$parts[1]
            [WinInput]::TapKey($vk)
        }
        "JIGGLE" {
            [WinInput]::JiggleMouse()
        }
        "EXIT" {
            break
        }
    }
}
