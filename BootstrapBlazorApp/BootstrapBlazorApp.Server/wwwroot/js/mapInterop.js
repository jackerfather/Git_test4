let map = null;
let currentPopup = null;
let markerCache = [];
let provinceCounts = {};
let provinceCenters = {};
let dotNetRef = null;
const ZOOM_THRESHOLD = 9; // 缩放阈值：<9级显聚合点，≥9级显站点

/**
 * 初始化天地图（核心修复：添加首次渲染）
 */
export function initMap(containerId, center, zoom, counts, centers, ref) {
    if (!window.T) {
        console.error("天地图API未加载！请检查index.html中是否引入有效密钥的API脚本。");
        return;
    }

    // 销毁旧地图实例（避免重复创建）
    if (map) destroyMap();

    // 保存全局数据
    provinceCounts = counts;
    provinceCenters = centers;
    dotNetRef = ref;

    // 创建新地图实例
    map = new T.Map(containerId);
    map.centerAndZoom(new T.LngLat(center.lng, center.lat), zoom);
    map.enableScrollWheelZoom();

    // 添加矢量底图和注记层

    // 替换为深色瓦片（核心修改）
    const vecLayer = new T.TileLayer("vec_c", { minZoom: 3, maxZoom: 18 });
    const cvaLayer = new T.TileLayer("cva_c", { minZoom: 3, maxZoom: 18 }); 
    map.addLayer(vecLayer);
    map.addLayer(cvaLayer);

    // 点击空白区域关闭弹窗
    map.addEventListener("click", (e) => {
        if (currentPopup && e.target === map) {
            map.removeOverLay(currentPopup);
            currentPopup = null;
        }
    });

    // 监听缩放事件（用于后续缩放切换）
    map.addEventListener("zoomend", handleZoomLevelChange);
    // 【核心修复】地图初始化完成后，主动触发一次渲染（关键！）
    map.addEventListener("load", handleZoomLevelChange);

    console.log("地图初始化完成，已触发首次渲染");
}

/**
 * 核心渲染函数：根据缩放级别切换聚合点/站点
 */
function handleZoomLevelChange() {
    if (!map) return;

    const currentZoom = map.getZoom();
    clearAllMarkers(); // 清除现有标记，避免重复

    if (currentZoom < ZOOM_THRESHOLD) {
        // 缩放<9级：渲染省份聚合点（一进去就显示这个）
        renderProvinceMarkers();
    } else {
        // 缩放≥9级：渲染当前省份的具体站点
        renderProvinceStations();
    }
}

/**
 * 渲染省份聚合点（带数字标识，一进去就显示）
 */
function renderProvinceMarkers() {
    if (!provinceCounts || !provinceCenters) return;

    Object.keys(provinceCounts).forEach(provinceName => {
        const count = provinceCounts[provinceName];
        const center = provinceCenters[provinceName];
        if (!center) return;

        // 创建带数字的自定义聚合点（蓝色圆形，白色数字）
        const marker = new T.Marker(new T.LngLat(center.lng, center.lat), {
            icon: new T.Icon({
                // 用SVG创建自定义图标（无需额外图片，兼容性好）
                iconUrl: `data:image/svg+xml;charset=UTF-8,%3Csvg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 40 40"%3E%3Ccircle cx="20" cy="20" r="18" fill="%234299e1" stroke="white" stroke-width="2"/%3E%3Ctext x="20" y="25" font-family="Arial" font-size="16" font-weight="bold" text-anchor="middle" fill="white"%3E${count}%3C/text%3E%3C/svg%3E`,
                iconSize: new T.Point(40, 40), // 图标大小
                iconAnchor: new T.Point(20, 20) // 锚点（对准圆心）
            })
        });

        // 点击聚合点：缩放至该省份，并渲染站点
        marker.addEventListener("click", () => {
            map.centerAndZoom(new T.LngLat(center.lng, center.lat), ZOOM_THRESHOLD);
        });

        map.addOverLay(marker);
        markerCache.push(marker);
    });

    console.log(`已渲染 ${markerCache.length} 个省份聚合点`);
}

/**
 * 渲染当前省份的具体站点（缩放≥9级时触发）
 */
async function renderProvinceStations() {
    if (!dotNetRef) return;

    // 从Blazor获取当前地图中心对应的省份（这里简化为陕西，可扩展为自动识别）
    const currentProvince = getProvinceByCenter();
    // 调用Blazor方法，获取该省份的站点数据
    const stations = await dotNetRef.invokeMethodAsync("GetStationsForProvince", currentProvince);
    if (!stations || stations.length === 0) return;

    // 渲染每个站点（复用原有addMarker逻辑）
    stations.forEach(station => {
        const marker = new T.Marker(new T.LngLat(station.lng, station.lat));

        // 站点点击事件（弹窗+详情跳转）
        marker.addEventListener("click", (e) => {
            /*           e.stopPropagation(); // 阻止冒泡关闭弹窗*/
            if (currentPopup) map.removeOverLay(currentPopup);

            // 弹窗内容（含省份信息）
            const popupContent = `
                <div style="padding: 10px; min-width: 260px; background: white; border-radius: 6px; box-shadow: 0 2px 12px rgba(0,0,0,0.15);">
                    <h4 style="margin: 0 0 8px 0; color: #2d3748; font-size: 16px;">${station.name}</h4>
                    <div style="font-size: 14px; color: #4a5568; line-height: 1.6;">
                        <p style="margin: 4px 0;"><strong>省份：</strong>${station.province}</p>
                        <p style="margin: 4px 0;"><strong>站ID：</strong>${station.id}</p>
                        <p style="margin: 4px 0;"><strong>类型：</strong>${station.type}</p>
                        <p style="margin: 4px 0;"><strong>状态：</strong>${station.status}</p>
                        <p style="margin: 4px 0;"><strong>地址：</strong>${station.address}</p>
                    </div>
                    <button class="popup-detail-btn" style="margin-top: 10px; padding: 6px 16px; background: #4299e1; color: white; border: none; border-radius: 4px; cursor: pointer;">
                        查看详情
                    </button>
                </div>
            `;

            currentPopup = new T.InfoWindow(popupContent, { offset: new T.Point(0, -30) });
            // 弹窗按钮点击事件（跳转详情页）
            currentPopup.addEventListener("open", () => {
                const btn = currentPopup.getElement().querySelector(".popup-detail-btn");
                if (btn) {
                    btn.onclick = () => {
                        dotNetRef.invokeMethodAsync("OnPopupButtonClick", station.id);
                        map.removeOverLay(currentPopup);
                    };
                }
            });

            map.openInfoWindow(currentPopup, new T.LngLat(station.lng, station.lat));
        });

        map.addOverLay(marker);
        markerCache.push(marker);
    });

    console.log(`已渲染 ${markerCache.length} 个站点`);
}

/**
 * 辅助函数：根据地图中心获取省份（简化版，可扩展为真实地理编码）
 */

function getProvinceByCenter() {
    const center = map.getCenter();
    const lng = center.lng;
    const lat = center.lat;

    // 陕西：经度105-111，纬度31-39
    if (lng > 105 && lng < 111 && lat > 31 && lat < 39) {
        return "陕西";
    }
    // 江苏：经度116-122，纬度30-36
    else if (lng > 116 && lng < 122 && lat > 30 && lat < 36) {
        return "江苏";
    }
    // 浙江：经度118-123，纬度27-31
    else if (lng > 118 && lng < 123 && lat > 27 && lat < 31) {
        return "浙江";
    }
    // 默认返回陕西（避免无匹配时空白）
    else {
        return "陕西";
    }
}

/**
 * 清除所有标记和弹窗
 */
function clearAllMarkers() {
    markerCache.forEach(marker => map.removeOverLay(marker));
    markerCache = [];
    if (currentPopup) {
        map.removeOverLay(currentPopup);
        currentPopup = null;
    }
}

/**
 * 销毁地图实例（释放资源）
 */
export function destroyMap() {
    if (map) {
        // 1. 清除所有标记和弹窗（原来的 clearAllMarkers 逻辑）
        clearAllMarkers();

        // 2. 移除地图相关的事件监听（如果有添加过的话）
        map.removeEventListener("click");
        map.removeEventListener("zoomend");
        map.removeEventListener("load");

        // 3. 将地图从 DOM 中移除（假设地图容器是通过特定方式添加的，这里简单示例）
        const mapContainer = document.getElementById('mapContainer');
        if (mapContainer && mapContainer.firstChild) {
            mapContainer.removeChild(mapContainer.firstChild);
        }

        // 4. 置空 map 变量，帮助垃圾回收
        map = null;
        console.log("地图资源已清理");
    }
}
