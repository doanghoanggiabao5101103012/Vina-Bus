#include <iostream>
#include <fstream>
#include <sstream>
#include <string>
#include <vector>
#include <queue>
#include <map>
#include <utility>
#include <algorithm>
#include <emscripten.h>
using namespace std;

const int maxN = 1e5 + 1;
const double inf = 1e18;
const char nl = '\n';
const double HE_SO_DI_BO = 5.0;     //  1 m đi bộ "mệt" bằng 3 m đi bus
const double PHAT_LEN_XE = 500.0;   //  phạt mỗi lần lên xe / đổi tuyến

int dinh, canh;

struct point {
    double lat, lon;
};

struct Edge {
    int v;
    double w;
    int id; // bus id, -1 = walking
};

// [MỚI] trạng thái = (đỉnh, tuyến đang đi)
typedef pair<int, int> State;

vector<vector<Edge>> E(maxN);
point List[maxN];

extern "C" {

EMSCRIPTEN_KEEPALIVE
void input() {
    ifstream file("A..MapNode.txt");
    if (!file) {
        cerr << "Khong mo duoc file A..MapNode.txt" << nl;
        exit(1);
    }

    file >> dinh >> canh;

    for (int i = 0; i < dinh; i++) {
        int id, stop;
        file >> id >> List[id].lat >> List[id].lon >> stop;
    }

    for (int i = 0; i < canh; i++) {
        int u, v, type, id;
        double w;
        file >> u >> v >> w >> type >> id;
        E[u].push_back({v, w, id});
    }
}

EMSCRIPTEN_KEEPALIVE
// [SỬA] trả về danh sách (đỉnh, tuyến dùng để đi tới đỉnh đó)
vector<State> dijkstra(int s, int e) {
    map<State, double> dist;
    map<State, State> trace;
    typedef pair<double, State> Item;
    priority_queue<Item, vector<Item>, greater<Item>> q;

    State start(s, -1);             // lúc đầu đang đi bộ
    dist[start] = 0.0;
    q.push({0.0, start});

    while (!q.empty()) {
        double du = q.top().first;
        State cur = q.top().second;
        q.pop();

        if (du > dist[cur]) continue;   // bản cũ trong hàng đợi

        int u = cur.first, route = cur.second;
        if (u == e) {                   // tới đích: truy vết
            vector<State> path;
            while (cur != start) {
                path.push_back(cur);
                cur = trace[cur];
            }
            path.push_back(start);
            reverse(path.begin(), path.end());
            return path;
        }

        for (const Edge &edge : E[u]) {
            double cost;
            if (edge.id == -1) {
                cost = edge.w * HE_SO_DI_BO;                  // theo chiều dài
            } else {
                cost = edge.w;
                if (edge.id != route) cost += PHAT_LEN_XE;    // lên xe / đổi tuyến
            }

            State next(edge.v, edge.id);
            if (!dist.count(next) || dist[next] > du + cost) {
                dist[next] = du + cost;
                trace[next] = cur;
                q.push({dist[next], next});
            }
        }
    }
    return {};
}

EMSCRIPTEN_KEEPALIVE
void output(int s, int e) {
    ofstream ofile("A..ketqua.txt");    // [SỬA] mở ngay đầu => luôn xóa kết quả cũ

    if (s < 0 || s >= dinh || e < 0 || e >= dinh) {
        cout << "Invalid" << nl;
        return;                         // file rỗng
    }

    vector<State> path = dijkstra(s, e);
    if (path.empty()) {
        cout << "Unreachable" << nl;
        return;                         // file rỗng
    }

    if (path.size() == 1) {             // s == e
        ofile << -1 << " " << s << nl;
        return;
    }

    // [SỬA] tuyến đã nằm sẵn trong path, không cần chosen[] nữa
    for (int i = 1; i < (int)path.size(); ++i) {
        int node = path[i].first, route = path[i].second;
        if (i == 1 || route != path[i - 1].second) {
            if (i > 1) ofile << nl;
            ofile << route << " " << path[i - 1].first;
        }
        ofile << " " << node;
    }
    ofile << nl;
}
EMSCRIPTEN_KEEPALIVE
int main() {
    ios_base::sync_with_stdio(false);
    cin.tie(nullptr);

    input();

    int s, e;
    if (cin >> s >> e) {
        output(s, e);
    }

    return 0;
}
}