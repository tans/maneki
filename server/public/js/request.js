const request=axios.create({
	baseURL: "",
	timeout: 30000,
	withCredentials: true,
	responseType: "json"
});

request.interceptors.response.use(function (res) {
	if (res.data&&res.data.status===false) {
		toast.error({ message: res.data.content });
		return Promise.reject(res.data.content);
	}
	return res.data;
});

request.interceptors.request.use(
	function (config) {
		// Do something before request is sent
		return config;
	},
	function (error) {
		// Do something with request error
		return Promise.reject(error);
	}
);
