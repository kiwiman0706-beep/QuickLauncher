using System.Collections.Generic;
using System.Web.Script.Serialization;

namespace QuickLauncher
{
    static class Json
    {
        static JavaScriptSerializer S() => new JavaScriptSerializer { MaxJsonLength = int.MaxValue, RecursionLimit = 256 };
        public static string Ser(object o) => S().Serialize(o);
        public static object Parse(string s) => S().DeserializeObject(s);
        public static Dictionary<string, object> Obj(string s)
        {
            try { return Parse(s) as Dictionary<string, object> ?? new Dictionary<string, object>(); }
            catch { return new Dictionary<string, object>(); }
        }
        public static string Str(this Dictionary<string, object> d, string k, string def = null) =>
            d != null && d.TryGetValue(k, out var v) && v != null ? v.ToString() : def;
        public static bool Bool(this Dictionary<string, object> d, string k, bool def = false) =>
            d != null && d.TryGetValue(k, out var v) && v is bool b ? b : def;
        public static int Int(this Dictionary<string, object> d, string k, int def = 0)
        {
            if (d == null || !d.TryGetValue(k, out var v) || v == null) return def;
            try { return System.Convert.ToInt32(v); } catch { return def; }
        }
    }
}
