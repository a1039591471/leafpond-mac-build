param([int]$ParentPid)

$source = @"
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Windows.Forms;

public class AltSpaceHook
{
    private const int WH_KEYBOARD_LL = 13;
    private const int WM_SYSKEYDOWN = 0x0104;
    private const int WM_SYSKEYUP = 0x0105;

    private delegate IntPtr LowLevelKeyboardProc(int nCode, IntPtr wParam, IntPtr lParam);

    [StructLayout(LayoutKind.Sequential)]
    private struct KBDLLHOOKSTRUCT
    {
        public uint vkCode;
        public uint scanCode;
        public uint flags;
        public uint time;
        public IntPtr dwExtraInfo;
    }

    [DllImport("user32.dll", SetLastError = true)]
    private static extern IntPtr SetWindowsHookEx(int idHook, LowLevelKeyboardProc lpfn, IntPtr hMod, uint dwThreadId);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool UnhookWindowsHookEx(IntPtr hhk);

    [DllImport("user32.dll")]
    private static extern IntPtr CallNextHookEx(IntPtr hhk, int nCode, IntPtr wParam, IntPtr lParam);

    [DllImport("kernel32.dll", CharSet = CharSet.Auto)]
    private static extern IntPtr GetModuleHandle(string lpModuleName);

    [DllImport("user32.dll")]
    private static extern short GetAsyncKeyState(int vKey);

    private static IntPtr hookId = IntPtr.Zero;
    private static LowLevelKeyboardProc proc = HookCallback;
    private static bool down = false;
    private static int parentPid = 0;

    public static void Start(int pid)
    {
        parentPid = pid;
        hookId = SetWindowsHookEx(WH_KEYBOARD_LL, proc, GetModuleHandle(null), 0);
        if (hookId == IntPtr.Zero)
        {
            Console.WriteLine("HOOK_FAILED " + Marshal.GetLastWin32Error());
            Console.Out.Flush();
            return;
        }
        Console.WriteLine("HOOK_READY");
        Console.Out.Flush();

        System.Windows.Forms.Timer timer = new System.Windows.Forms.Timer();
        timer.Interval = 2000;
        timer.Tick += delegate { CheckParent(); };
        timer.Start();
        Application.Run();
    }

    private static void CheckParent()
    {
        try
        {
            Process.GetProcessById(parentPid);
        }
        catch
        {
            Environment.Exit(0);
        }
    }

    private static IntPtr HookCallback(int nCode, IntPtr wParam, IntPtr lParam)
    {
        if (nCode >= 0)
        {
            KBDLLHOOKSTRUCT info = (KBDLLHOOKSTRUCT)Marshal.PtrToStructure(lParam, typeof(KBDLLHOOKSTRUCT));
            bool alt = (GetAsyncKeyState(0x12) & 0x8000) != 0;
            if (info.vkCode == 0x20 && alt)
            {
                if (wParam == (IntPtr)WM_SYSKEYDOWN)
                {
                    if (!down)
                    {
                        down = true;
                        Console.WriteLine("ALT_SPACE");
                        Console.Out.Flush();
                    }
                    return (IntPtr)1;
                }
                if (wParam == (IntPtr)WM_SYSKEYUP)
                {
                    down = false;
                    return (IntPtr)1;
                }
            }
        }
        return CallNextHookEx(hookId, nCode, wParam, lParam);
    }
}
"@

Add-Type -TypeDefinition $source -ReferencedAssemblies System.Windows.Forms
[AltSpaceHook]::Start($ParentPid)
